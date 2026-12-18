import { Router } from 'express';
import { z } from 'zod';
import { requireAuth,requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ProtectionCheckout } from './protectionCheckout.model.js';
import { ApiError } from '../../middleware/errorHandler.js';
import * as service from './protectionCheckout.service.js';
import { CONDITIONS } from './protectionActivation.js';
const id=z.string().regex(/^[a-f0-9]{24}$/i);
const key=z.string().uuid();
const prepare=z.object({key,kind:z.enum(['amc','extended-warranty']),plan:id,appliance:id,pincode:z.string().regex(/^[1-9][0-9]{5}$/,'Enter a valid 6-digit pincode'),invoiceFileId:id.optional(),expectedPrice:z.number().nonnegative(),units:z.number().int().min(1).max(20).optional(),ageBand:z.enum(['under2','from2to5','over5']).optional(),condition:z.enum(CONDITIONS).optional(),invoiceValue:z.number().positive().max(10000000).optional(),contact:z.object({name:z.string().trim().min(2).max(80),phone:z.string().trim().regex(/^[6-9][0-9]{9}$/,'Enter a valid 10-digit mobile number'),email:z.union([z.string().trim().email().max(120),z.literal('')]).optional()}).strict().optional(),address:z.object({line:z.string().trim().min(5,'Enter the full service address').max(240),city:z.string().trim().min(2).max(80),state:z.string().trim().min(2).max(80)}).strict().optional()}).strict();
const byKey=validate(z.object({key}),'params');
const handle=fn=>async(req,res,next)=>{try{res.json({data:await fn(req)});}catch(e){next(e);}};
export const protectionCheckoutRouter=Router();
protectionCheckoutRouter.use(requireAuth);
protectionCheckoutRouter.get('/:key/invoice',byKey,requireRole('customer','super_admin'),async(req,res,next)=>{
  try{
    const checkout=await ProtectionCheckout.findOne({key:req.params.key,...(req.user.role==='customer'?{user:req.user.id}:{})}).select('+invoiceData');
    if(!checkout?.invoiceData)throw new ApiError(404,'Invoice not found');
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(checkout.invoiceName)}`});
    res.type(checkout.invoiceMimeType).send(checkout.invoiceData);
  }catch(e){next(e);}
});
protectionCheckoutRouter.use(requireRole('customer'));
// AMC has its own purchase journey now (/api/v1/amc); this checkout is NCC Shield's. Earlier AMC checkouts still load and settle.
const notAmc=(req,_res,next)=>req.body?.kind==='amc'?next(new ApiError(410,'AMC plans are bought from the AMC section now. Please start again there.')):next();
protectionCheckoutRouter.post('/eligibility',notAmc,validate(prepare.omit({key:true,expectedPrice:true})),handle(async req=>{const r=await service.assess(req.body.kind,req.body.plan,req.user.id,req.body.appliance,req.body.invoiceFileId,{ageBand:req.body.ageBand,units:req.body.units||1});return {eligible:true,plan:r.plan,ageBand:r.band,unitPrice:r.unitPrice,total:r.total};}));
protectionCheckoutRouter.post('/',notAmc,validate(prepare),handle(req=>service.prepareCheckout(req.user.id,req.body)));
protectionCheckoutRouter.get('/:key',byKey,handle(req=>service.inspectCheckout(req.user.id,req.params.key)));
protectionCheckoutRouter.post('/:key/payment',byKey,handle(req=>service.initiatePayment(req.user.id,req.params.key)));
protectionCheckoutRouter.post('/:key/verify-payment',byKey,validate(z.object({razorpayPaymentId:z.string().min(1),razorpaySignature:z.string().min(1)}).strict()),handle(req=>service.confirmCheckout(req.user.id,req.params.key,req.body)));
protectionCheckoutRouter.post('/:key/reconcile-payment',byKey,handle(req=>service.confirmCheckout(req.user.id,req.params.key,{}, {reconcile:true})));
