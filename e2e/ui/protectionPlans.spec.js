import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
const API='http://localhost:4111/api/v1';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWMwTluFFTEMLQkAb9lQwZVmGW0AAAAASUVORK5CYII=','base64');
// Plans activate only after NCC verifies the product (client Buy Section brief).
async function verifyAndApprove(request,kind,id,customerToken,adminToken){
 const auth={Authorization:`Bearer ${customerToken}`};
 const docs=[['product','p.png','image/png',PNG],['serial','s.png','image/png',PNG],...(kind==='amc'?[]:[['invoice','i.pdf','application/pdf',Buffer.from('%PDF-1.4\n%%EOF')]])];
 for(const [docKind,name,mimeType,buffer] of docs){const r=await request.post(`${API}/warranty-amc/activation/${kind}/${id}/documents`,{headers:auth,multipart:{kind:docKind,file:{name,mimeType,buffer}}});expect(r.status()).toBe(200);}
 await call(request,'post',`/warranty-amc/activation/${kind}/${id}/submit`,customerToken,{serialNumber:'SER-12345'});
 await call(request,'post',`/super-admin/protection-verification/${kind}/${id}/decision`,adminToken,{action:'approve'});
}
async function call(request,method,path,token,data){const res=await request[method](`${API}${path}`,{headers:{Authorization:`Bearer ${token}`},...(data?{data}:{})});const body=await res.json();if(!res.ok())throw new Error(`${path}: ${JSON.stringify(body.error)}`);return body.data;}
async function login(request,role,identifier){if(role==='customer'||role==='service_provider')return call(request,'post','/auth/login','',{role,identifier,password:'password123'});await request.post(`${API}/auth/otp/send`,{data:{role,identifier}});const code=(await(await request.get(`${API}/_dev/last-otp/${encodeURIComponent(identifier)}`)).json()).data.code;return call(request,'post','/auth/otp/verify','',{role,identifier,code});}
test('real AMC details, protection cards and named coverage lead to a saved, trackable service request',async({page,request})=>{
 test.setTimeout(150000);await page.setViewportSize({width:390,height:844});const tag=randomUUID().slice(0,8),planName=`AC Silver Care ${tag}`;
 const email=`protection-admin-${tag}@e2e.test`;await request.post(`${API}/_dev/test-user`,{data:{role:'super_admin',email,password:'password123'}});const admin=await login(request,'super_admin',email);
 const cities=await call(request,'get','/super-admin/cities',admin.accessToken);if(!(cities.items||cities).some(c=>c.name==='Indore'))await call(request,'post','/super-admin/cities',admin.accessToken,{name:'Indore',state:'Madhya Pradesh',status:'Active'});
 const phone=`9${String(Math.floor(Math.random()*1e9)).padStart(9,'0')}`;await request.post(`${API}/_dev/test-user`,{data:{role:'customer',phone,name:'Protection Customer',password:'password123'}});const customer=await login(request,'customer',phone);
 await call(request,'post','/auth/addresses',customer.accessToken,{type:'Home',house:'15 Plan Street',city:'Indore',state:'Madhya Pradesh',pincode:'452001',isDefault:true,latitude:22.7196,longitude:75.8577});
 const appliance=await call(request,'post','/appliances',customer.accessToken,{nickname:'Bedroom AC',category:'AC',brand:'Voltas',modelNumber:'SPLIT-18',serialNumber:`AC-${tag}`,createSeparateUnit:true});
 const plan=await call(request,'post','/super-admin/plans/amc',admin.accessToken,{name:planName,tier:'Silver',applianceCategory:'AC',price:0,visitsTotal:3,durationMonths:12,benefits:['Three scheduled service visits','Filter and coil inspection'],description:'Care for your registered AC'});
 const {subscription}=await call(request,'post','/warranty-amc/amc/subscriptions',customer.accessToken,{plan:plan.id,category:'AC',brand:'Voltas',model:'SPLIT-18',appliance:appliance.id});
 const ewPlan=await call(request,'post','/super-admin/plans/extended-warranty',admin.accessToken,{name:`AC Extended Protect ${tag}`,applianceCategory:'AC',price:0,durationYears:1,claimsTotal:2,features:['Electrical failures']});
 const {order}=await call(request,'post','/warranty-amc/extended-warranty/orders',customer.accessToken,{plan:ewPlan.id,category:'AC',brand:'Voltas',modelName:'SPLIT-18',appliance:appliance.id});
 await verifyAndApprove(request,'amc',subscription.id,customer.accessToken,admin.accessToken);await verifyAndApprove(request,'extended-warranty',order.id,customer.accessToken,admin.accessToken);
 await page.addInitScript(s=>{localStorage.setItem('ncc_access_token_customer',s.accessToken);localStorage.setItem('ncc_user_customer',JSON.stringify(s.user));},customer);
 await page.goto('/profile');await page.getByRole('button',{name:`View ${planName} benefits`,exact:true}).click();await expect(page).toHaveURL(new RegExp(`/protection-plans/amc/${subscription.id}$`));await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:planName,exact:true})).toBeVisible();await expect(page.getByText('Bedroom AC',{exact:true})).toBeVisible();await expect(page.getByText('Three scheduled service visits',{exact:true})).toBeVisible();await expect(page.getByText('RO Membrane',{exact:false})).toHaveCount(0);
 await page.screenshot({path:'/tmp/protection-plan-mobile.png',fullPage:true});await page.reload();await expect(page.getByText('Three scheduled service visits',{exact:true})).toBeVisible();
 await page.getByLabel('Protection service issue',{exact:true}).fill('AC airflow is weak');await page.getByRole('button',{name:'Book AMC service',exact:true}).click();
 await page.getByText('Split AC',{exact:true}).click();await page.getByRole('button',{name:/^1\.5 Ton/}).click();await page.getByRole('button',{name:/Continue — Select Service/i}).click();await page.getByRole('button',{name:/Installation/i}).first().click();await page.getByRole('button',{name:/Continue — Schedule Visit/i}).click();
 await page.getByText(/Service Needed Now/i).click();await page.getByRole('button',{name:/Continue — Address & Payment/i}).click();await page.getByLabel('Wall type *',{exact:true}).selectOption('Brick');
 await expect(page.getByRole('region',{name:'Applied protection'}).getByText(planName,{exact:true})).toBeVisible();await expect(page.getByRole('region',{name:'Applied protection'})).toContainText(subscription.humanId);await page.screenshot({path:'/tmp/protection-named-discount.png',fullPage:true});
 const booked=page.waitForResponse(r=>r.url()===`${API}/bookings`&&r.request().method()==='POST');await page.getByRole('button',{name:/Pay ₹0 & Confirm Booking/}).click();const response=await booked;expect(response.status()).toBe(201);const {booking,serviceRequest}=(await response.json()).data;
 expect(serviceRequest.amcSubscription).toBe(subscription.id);expect(serviceRequest.extendedWarrantyOrder).toBeNull();expect(serviceRequest.description).toContain('airflow is weak');expect(booking.totalPrice).toBe(0);
 const ops=await call(request,'get',`/service-requests/${serviceRequest.id}`,admin.accessToken);expect(ops.id).toBe(serviceRequest.id);
 await call(request,'post',`/bookings/${booking.id}/cancel`,customer.accessToken,{reason:'Test cleanup'});
 await page.goto(`/protection-plans/amc/${subscription.id}`);await expect(page.getByText(booking.humanId,{exact:true})).toBeVisible();await expect(page.getByText('Cancelled',{exact:true})).toBeVisible();const detail=await call(request,'get',`/warranty-amc/amc/subscriptions/${subscription.id}`,customer.accessToken);expect(detail.purchase.visitsRemaining).toBe(3);
 await page.goto('/buy/my-warranty?kind=amc');await expect(page.getByRole('heading',{name:planName,exact:true})).toBeVisible();await expect(page.getByText('Comprehensive AMC Plan',{exact:true})).toHaveCount(0);await page.screenshot({path:'/tmp/protection-cards-mobile.png',fullPage:true});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'/tmp/protection-cards-desktop.png',fullPage:true});
 await page.goto(`/protection-plans/extended-warranty/${order.id}`);await expect(page.getByText('Electrical failures',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Raise a claim',exact:true})).toBeVisible();
 await page.goto('/buy/file-claim');await expect(page).toHaveURL(/\/protection-plans$/);await expect(page.getByText('Claim Ticket Raised!',{exact:true})).toHaveCount(0);
});

// A Shield approved during the brand warranty has not started, so no screen may call it active.
test('a Shield that starts after the brand warranty is not shown as active',async({page,request})=>{
 const phone=`9${String(Math.floor(Math.random()*1e9)).padStart(9,'0')}`;await request.post(`${API}/_dev/test-user`,{data:{role:'customer',phone,name:'Upcoming Customer',password:'password123'}});const customer=await login(request,'customer',phone);
 const at=days=>new Date(Date.now()+days*864e5).toISOString(),plan=(id,planName,validFrom)=>({id,planName,paid:true,status:'Active',verificationStatus:'Approved',activation:{required:true,status:'Approved'},applianceCategory:'TV',brand:'LG',claimsTotal:2,claimsRemaining:2,validFrom,validTill:at(900)});
 let plans=[plan('a'.repeat(24),'Upcoming Shield',at(200))];
 await page.route(`${API}/warranty-amc/extended-warranty/orders`,r=>r.fulfill({json:{data:plans}}));
 await page.addInitScript(s=>{localStorage.setItem('ncc_access_token_customer',s.accessToken);localStorage.setItem('ncc_user_customer',JSON.stringify(s.user));},customer);
 await page.setViewportSize({width:390,height:844});await page.goto('/protection-plans');
 const upcoming=page.getByRole('article').filter({hasText:'Upcoming Shield'});await expect(upcoming).toContainText('Starts after brand warranty');await expect(upcoming.getByText('Active',{exact:true})).toHaveCount(0);
 await page.getByLabel('Plan status').selectOption('Starts after brand warranty');await expect(upcoming).toBeVisible();await page.getByLabel('Plan status').selectOption('Active');await expect(upcoming).toHaveCount(0);
 await page.goto('/profile');await expect(page.getByText(/^Starts \d/).filter({visible:true})).toHaveCount(1);
 await page.setViewportSize({width:1440,height:1000});await page.reload();await expect(page.getByText('My Upcoming Plan',{exact:true}).filter({visible:true})).toHaveCount(1);await expect(page.getByText('My Active Plan',{exact:true})).toHaveCount(0);
 // One that has already started is shown first.
 plans=[...plans,plan('b'.repeat(24),'Running Shield',at(-5))];await page.reload();await expect(page.getByText('My Active Plan',{exact:true}).filter({visible:true})).toHaveCount(1);await expect(page.getByText('Running Shield',{exact:true}).filter({visible:true}).first()).toBeVisible();await expect(page.getByText(/^Starts \d/)).toHaveCount(0);
});
