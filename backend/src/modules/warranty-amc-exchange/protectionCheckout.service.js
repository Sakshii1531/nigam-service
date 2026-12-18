import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { AMCPlan } from './amcPlan.model.js';
import { AMCSubscription } from './amcSubscription.model.js';
import { ExtendedWarrantyPlan } from './extendedWarrantyPlan.model.js';
import { ExtendedWarrantyOrder } from './extendedWarrantyOrder.model.js';
import { ProtectionCheckout } from './protectionCheckout.model.js';
import { OwnedAppliance } from '../service-requests/ownedAppliance.model.js';
import { CatalogueBrand } from '../catalog/catalogueBrand.model.js';
import { Category } from '../catalog/category.model.js';
import { User } from '../auth/user.model.js';
import { Payment } from '../payments-wallet/payment.model.js';
import { createRazorpayOrder, verifyRazorpaySignature, verifyCapturedPayment, findCapturedPayment } from '../payments-wallet/paymentGateway.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { env } from '../../config/env.js';
import { extendedWarrantyWindow } from '../shared/brandWarranty.js';
import { ageBandFor, amcUnitPrice, CONDITIONS, copyApplianceDocuments, missingForReview } from './protectionActivation.js';
import { emit as emitNotification, emitToAdmins } from '../notifications/notification.service.js';

const purchaseModel=kind=>kind==='amc'?AMCSubscription:ExtendedWarrantyOrder;
const targetType=kind=>kind==='amc'?'amc':'extended_warranty';
function endDate(months,now=new Date()){const end=new Date(now);const day=end.getDate();end.setDate(1);end.setMonth(end.getMonth()+months);const last=new Date(end.getFullYear(),end.getMonth()+1,0).getDate();end.setDate(Math.min(day,last));return end;}
const sum=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
async function owned(userId,key){const checkout=await ProtectionCheckout.findOne({user:userId,key});if(!checkout)throw new ApiError(404,'Checkout not found');return checkout;}
async function view(checkout){
  const purchase=await purchaseModel(checkout.kind).findOne({_id:checkout.purchase,user:checkout.user}).populate(checkout.kind==='amc'?'plan':'appliance');
  if(!purchase)throw new ApiError(404,'Protection purchase not found');
  const json=purchase.toJSON();
  const purchaseView=checkout.kind==='amc'&&purchase.planSnapshot?{...json,plan:{...json.plan,...json.planSnapshot}}:json;
  return {key:checkout.key,kind:checkout.kind,amount:checkout.amount,purchase:purchaseView,invoice:checkout.invoiceName?{name:checkout.invoiceName,mimeType:checkout.invoiceMimeType}:null};
}
export async function inspectCheckout(userId,key){return view(await owned(userId,key));}

export async function assess(kind,planId,userId,applianceId,invoiceFileId,{ageBand,units=1}={}){
  const plan=await (kind==='amc'?AMCPlan:ExtendedWarrantyPlan).findOne({_id:planId,isActive:true});
  if(!plan)throw new ApiError(404,'This plan is no longer available');
  const appliance=await OwnedAppliance.findOne({_id:applianceId,user:userId,deletedAt:null});
  if(!appliance)throw new ApiError(404,'Appliance not found');
  if(plan.applianceCategory&&plan.applianceCategory!==appliance.category)throw new ApiError(400,'This plan does not cover that appliance category');
  const [brand,category]=await Promise.all([
    CatalogueBrand.findOne({nameKey:String(appliance.brand||'').trim().toLowerCase(),categories:appliance.category,isActive:true}),
    Category.exists({key:appliance.category,isActive:true}),
  ]);
  if(!brand||!category)throw new ApiError(400,'This brand is not currently offered for protection in the selected category');
  const count=kind==='amc'?plan.visitsTotal:plan.claimsTotal;
  if(!(count>0))throw new ApiError(400,'No service allowance is configured for this plan. Contact NCC before purchasing.');
  if(!(appliance.modelNumber||appliance.model)?.trim())throw new ApiError(400,'Add the model number to your saved appliance');
  if(appliance.purchaseDate&&appliance.purchaseDate>new Date())throw new ApiError(400,'Purchase date cannot be in the future');
  const maxMonths=plan.maxApplianceAgeMonths;
  if(maxMonths!=null){
    if(!appliance.purchaseDate)throw new ApiError(400,'Add the appliance purchase date to check eligibility');
    if(endDate(maxMonths,appliance.purchaseDate)<new Date())throw new ApiError(400,kind==='amc'?`This plan covers appliances up to ${maxMonths} months old`:'Your device is not eligible for NCC Shield. You can explore our AMC plans for continued product support.',{code:kind==='amc'?'TOO_OLD':'SHIELD_NOT_ELIGIBLE'});
  }
  let band=null,unitPrice=plan.price;
  if(kind==='amc'){
    band=ageBandFor(appliance.purchaseDate)||ageBand||null;
    if(!band)throw new ApiError(400,'Choose the approximate age of your appliance');
    unitPrice=amcUnitPrice(plan,band);
    if(!Number.isInteger(units)||units<1||units>(plan.maxUnits||5))throw new ApiError(400,`This plan can cover 1 to ${plan.maxUnits||5} units in one purchase`);
    // Client brief: real product photos are mandatory before an AMC is bought.
    if(!appliance.documents?.some(d=>d.kind==='photo'))throw new ApiError(400,'Add a clear, recent photo of the product to continue');
    if(plan.requiresSerialPhoto&&!appliance.documents?.some(d=>d.kind==='serial'))throw new ApiError(400,'Add a photo of the serial number label to continue');
    if(!appliance.serialNumber?.trim())throw new ApiError(400,'Add the serial number to your saved appliance');
  }
  const invoice=invoiceFileId?appliance.documents.find(d=>String(d.fileId)===invoiceFileId&&d.kind==='invoice'):null;
  if(invoiceFileId&&!invoice)throw new ApiError(400,'Choose a purchase invoice belonging to this appliance');
  if(plan.requiresInvoice&&!invoice)throw new ApiError(400,'This plan requires the appliance purchase invoice');
  return {plan,appliance,brand,invoice,band,unitPrice,total:kind==='amc'?unitPrice*units:plan.price};
}
export async function prepareCheckout(userId,data){
  const extras={units:data.kind==='amc'?data.units||1:1,ageBand:data.ageBand||null,condition:data.condition||null,invoiceValue:data.invoiceValue??null,contact:data.contact||null,address:data.address||null};
  const fingerprint=sum({kind:data.kind,plan:data.plan,appliance:data.appliance,pincode:data.pincode,invoiceFileId:data.invoiceFileId||null,...extras});
  let checkout=await ProtectionCheckout.findOne({user:userId,key:data.key});
  if(checkout){if(checkout.fingerprint!==fingerprint)throw new ApiError(409,'This checkout already belongs to another selection. Start a new checkout.');return view(checkout);}
  const {plan,appliance,brand,invoice,band,unitPrice,total}=await assess(data.kind,data.plan,userId,data.appliance,data.invoiceFileId,{ageBand:extras.ageBand,units:extras.units});
  if(total!==data.expectedPrice)throw new ApiError(409,'The plan price changed. Reload and review the updated price before paying.');
  if(data.kind!=='amc'&&!(extras.invoiceValue>0))throw new ApiError(400,'Enter the invoice value of your device');
  if(data.kind==='amc'&&!CONDITIONS.includes(extras.condition))throw new ApiError(400,'Tell us the current condition of the product');
  let invoiceData;
  if(invoice){
    if(invoice.size>10*1024*1024)throw new ApiError(400,'Invoice must be 10 MB or smaller');
    const bucket=new mongoose.mongo.GridFSBucket(mongoose.connection.db,{bucketName:'applianceDocuments'});
    if(!(await bucket.find({_id:invoice.fileId}).hasNext()))throw new ApiError(400,'The selected invoice is no longer available');
    const chunks=[];let size=0;for await(const chunk of bucket.openDownloadStream(invoice.fileId)){size+=chunk.length;if(size>10*1024*1024)throw new ApiError(400,'Invoice must be 10 MB or smaller');chunks.push(chunk);}invoiceData=Buffer.concat(chunks);
  }
  const user=await User.findById(userId).select('name phone email');
  const months=data.kind==='amc'?plan.durationMonths:plan.durationYears*12;
  const cover={covered:plan.covered||[],notCovered:plan.notCovered||[],terms:plan.terms||''};
  const snapshot=data.kind==='amc'?{name:plan.name,tier:plan.tier,description:plan.description,benefits:plan.benefits,price:unitPrice,basePrice:plan.price,units:extras.units,ageBand:band,total,durationMonths:months,visitsTotal:plan.visitsTotal,requiresInvoice:plan.requiresInvoice,maxApplianceAgeMonths:plan.maxApplianceAgeMonths,
      preventiveServices:plan.preventiveServices,gasServices:plan.gasServices,filterChanges:plan.filterChanges,breakdownVisits:plan.breakdownVisits,labourCovered:plan.labourCovered,partsCovered:plan.partsCovered,requiresSerialPhoto:plan.requiresSerialPhoto,...cover}
    :{name:plan.name,description:plan.description,features:plan.features,price:plan.price,durationYears:plan.durationYears,claimsTotal:plan.claimsTotal,requiresInvoice:plan.requiresInvoice,maxApplianceAgeMonths:plan.maxApplianceAgeMonths,
      cashlessRepair:plan.cashlessRepair,genuineParts:plan.genuineParts,pickupDrop:plan.pickupDrop,...cover};
  const contact={name:extras.contact?.name||user.name,phone:extras.contact?.phone||user.phone,email:extras.contact?.email??user.email??''};
  const address=extras.address?{...extras.address,pincode:data.pincode}:{pincode:data.pincode};
  const activation={required:true,status:'Awaiting Documents',serialNumber:appliance.serialNumber||'',history:[{byRole:'customer',by:userId,action:'Plan purchase started'}]};
  let created=null;
  const ewWindow=data.kind==='amc'?null:await extendedWarrantyWindow({brand:brand.name,purchaseDate:appliance.purchaseDate,months});
  const session=await mongoose.startSession();
  try{await session.withTransaction(async()=>{
    const common={user:userId,appliance:appliance._id,applianceCategory:appliance.category,brand:brand.name,pincode:data.pincode,paid:total===0,paidAt:total===0?new Date():undefined,checkoutKey:data.key,planSnapshot:snapshot,status:'Pending Activation',contact,address,activation};
    // Visits are per unit: two ACs on one AMC get twice the visits.
    const visits=data.kind==='amc'?plan.visitsTotal*extras.units:0;
    const payload=data.kind==='amc'?{...common,plan:plan._id,model:appliance.modelNumber||appliance.model,installationDate:appliance.purchaseDate,expiryDate:endDate(months),visitsTotal:visits,visitsRemaining:visits,units:extras.units,ageBand:band,condition:extras.condition}
      :{...common,tierId:plan.id,planName:plan.name,price:plan.price,fullName:contact.name,mobile:contact.phone,email:contact.email,modelNumber:appliance.modelNumber||appliance.model,serialNumber:appliance.serialNumber,invoiceValue:extras.invoiceValue,purchaseDate:appliance.purchaseDate,validFrom:ewWindow.validFrom,validTill:ewWindow.validTill,coverage:plan.features,terms:plan.terms||plan.description,claimsTotal:plan.claimsTotal,claimsRemaining:plan.claimsTotal};
    const [purchase]=await purchaseModel(data.kind).create([payload],{session});
    [checkout]=await ProtectionCheckout.create([{user:userId,key:data.key,kind:data.kind,fingerprint,purchase:purchase._id,amount:total,durationMonths:months,invoiceName:invoice?.name,invoiceMimeType:invoice?.mimeType,invoiceData}],{session});
    created=purchase._id;
  });}catch(error){
    if(error.code!==11000)throw error;
    checkout=await ProtectionCheckout.findOne({user:userId,key:data.key});
    if(!checkout||checkout.fingerprint!==fingerprint)throw new ApiError(409,'Checkout is already being prepared. Retry shortly.');
  }finally{await session.endSession();}
  if(created){
    // Keep the photos with the purchase, so later edits to the saved appliance
    // do not change what NCC verifies.
    const documents=await copyApplianceDocuments(appliance,{purchaseId:created,user:userId});
    if(documents.length)await purchaseModel(data.kind).updateOne({_id:created},{$push:{'activation.documents':{$each:documents}}});
    if(total===0)await afterPaid(data.kind,created);
  }
  return view(checkout);
}
function gateway(payment){return {orderId:payment.gatewayRef,amount:Math.round(payment.amount*100),currency:'INR',keyId:env.razorpay.keyId};}
export async function initiatePayment(userId,key){
  const checkout=await owned(userId,key), model=purchaseModel(checkout.kind);
  const purchase=await model.findById(checkout.purchase);
  if(purchase.paid)return {...await view(checkout),razorpay:null};
  if(checkout.kind==='amc'&&purchase.activation?.required){
    const missing=missingForReview('amc',purchase);
    if(missing.length)throw new ApiError(400,`Before paying, add ${missing.join(', ')}.`);
  }
  const filter={user:userId,targetType:targetType(checkout.kind),targetId:purchase._id};
  const existing=await Payment.findOne({...filter,status:{$in:['Pending','Success']}}).sort({createdAt:-1});
  if(existing)return {...await view(checkout),razorpay:gateway(existing)};
  const lock=await ProtectionCheckout.findOneAndUpdate({_id:checkout._id,$or:[{paymentPreparingAt:null},{paymentPreparingAt:{$lt:new Date(Date.now()-120000)}}]},{$set:{paymentPreparingAt:new Date()}});
  if(!lock)throw new ApiError(409,'Payment is being prepared. Retry shortly.');
  try{
    const already=await Payment.findOne({...filter,status:{$in:['Pending','Success']}}).sort({createdAt:-1});
    if(already)return {...await view(checkout),razorpay:gateway(already)};
    const order=await createRazorpayOrder({amount:checkout.amount,receipt:`${checkout.kind==='amc'?'amc':'ew'}_${purchase.id}`,notes:{protectionCheckout:key,targetId:purchase.id}});
    const payment=await Payment.create({...filter,amount:checkout.amount,method:'UPI',status:'Pending',gatewayRef:order.id});
    return {...await view(checkout),razorpay:gateway(payment)};
  }finally{await ProtectionCheckout.updateOne({_id:checkout._id},{$set:{paymentPreparingAt:null}});}
}
/**
 * A purchase started before product verification existed, but paid for now,
 * must be verified too. Returns nothing for purchases already set up for it.
 * Use only when an unpaid purchase becomes paid: plans paid earlier keep working.
 */
export function activationOnPayment(purchase){
  if(purchase.activation?.required)return {};
  return {status:'Pending Activation',activation:{required:true,status:'Awaiting Documents',history:[{byRole:'system',action:'Paid after product verification was introduced'}]}};
}
/** Settles an AMC / extended-warranty payment from Razorpay's own record (webhook or sweep). */
export async function reconcileProtectionPayment(payment){
  const checkout=await ProtectionCheckout.findOne({purchase:payment.targetId});
  if(!checkout)return null;
  return confirmCheckout(checkout.user,checkout.key,{},{reconcile:true});
}
export async function confirmCheckout(userId,key,data,{reconcile=false}={}){
  const checkout=await owned(userId,key),model=purchaseModel(checkout.kind);
  const purchase=await model.findById(checkout.purchase);
  if(purchase.paid){
    if(data.razorpayPaymentId){const previous=await Payment.findOne({targetType:targetType(checkout.kind),targetId:purchase._id,status:'Success'});if(previous&&previous.razorpayPaymentId!==data.razorpayPaymentId)throw new ApiError(409,'Purchase was paid with another payment');}
    return view(checkout);
  }
  const payment=await Payment.findOne({user:userId,targetType:targetType(checkout.kind),targetId:purchase._id,status:{$in:['Pending','Success']}}).sort({createdAt:-1});
  if(!payment)throw new ApiError(400,'Start payment first');
  let paymentId=data.razorpayPaymentId;
  if(reconcile){paymentId=await findCapturedPayment(payment.gatewayRef);if(!paymentId)throw new ApiError(409,'No captured payment was found yet. Wait briefly and check again.');}
  else if(!verifyRazorpaySignature({orderId:payment.gatewayRef,paymentId,signature:data.razorpaySignature}))throw new ApiError(400,'Payment signature verification failed');
  const capture=await verifyCapturedPayment({orderId:payment.gatewayRef,paymentId,amount:checkout.amount});
  const paidAt=new Date();
  const coverage=checkout.kind==='amc'?{expiryDate:endDate(checkout.durationMonths,paidAt)}:await extendedWarrantyWindow({brand:purchase.brand,purchaseDate:purchase.purchaseDate,months:checkout.durationMonths,from:paidAt});
  const session=await mongoose.startSession();
  try{await session.withTransaction(async()=>{
    const other=await Payment.exists({razorpayPaymentId:paymentId,status:'Success',_id:{$ne:payment._id}}).session(session);
    if(other)throw new ApiError(409,'This payment was already used');
    await Payment.updateOne({_id:payment._id},{$set:{status:'Success',razorpayPaymentId:paymentId,method:({card:'Card',netbanking:'NetBanking',wallet:'Wallet'})[capture.method]||'UPI'}},{session});
    await model.updateOne({_id:purchase._id,paid:false},{$set:{paid:true,paidAt,...coverage,...activationOnPayment(purchase)}},{session});
  });}finally{await session.endSession();}
  await afterPaid(checkout.kind,purchase._id);
  return view(checkout);
}

/**
 * Runs once a purchase is paid. Payment never activates a plan by itself:
 * an AMC whose photos were added before paying goes straight to NCC's review
 * queue; NCC Shield asks the customer to complete product verification.
 */
export async function afterPaid(kind,purchaseId){
  const model=purchaseModel(kind);
  const purchase=await model.findById(purchaseId);
  if(!purchase?.paid||!purchase.activation?.required||purchase.activation.status!=='Awaiting Documents')return;
  const label=kind==='amc'?'AMC plan':'NCC Shield';
  const name=purchase.planSnapshot?.name||purchase.planName||label;
  if(kind==='amc'&&!missingForReview(kind,purchase).length){
    const moved=await model.findOneAndUpdate({_id:purchase._id,'activation.status':'Awaiting Documents'},{$set:{'activation.status':'Under Review','activation.submittedAt':new Date()},$push:{'activation.history':{byRole:'system',action:'Sent for NCC verification after payment'}}},{new:true});
    if(moved){
      await emitNotification('protection.update',{user:purchase.user,kind,id:String(purchase._id),title:'AMC payment received',message:`We received your payment for ${name}. NCC is checking your product photos and will activate the plan once approved.`,dedupeKey:`protection:${purchase._id}:review`});
      await emitToAdmins('protection.review_admin',{kind,id:String(purchase._id),number:purchase.humanId,label,name});
    }
    return;
  }
  await emitNotification('protection.update',{user:purchase.user,kind,id:String(purchase._id),title:`Activate your ${label}`,message:`Payment received for ${name}. Complete product verification so NCC can activate your plan.`,dedupeKey:`protection:${purchase._id}:verify`});
}
