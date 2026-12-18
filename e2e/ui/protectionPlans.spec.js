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
// AMC has its own section now (My AMC); its journey is tested in amcJourney.spec.js.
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
