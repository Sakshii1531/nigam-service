import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Sidebar from '../../components/brand-admin/Sidebar';
import Topbar from '../../components/brand-admin/Topbar';
import { useWarrantyClaimLive } from '../../hooks/useWarrantyClaimLive';
import { apiRequest } from '../../lib/apiClient';
import { formatDateTime } from '../../lib/partnerWarrantyFormat';
const titles={assigned:'My open tickets',contacts:'Open contact requests',callbacks:'Callbacks today',awaitingCustomer:'Registered by me · Awaiting customer'};
const PAGE_LIMIT=25;
export default function MyWork(){
  const [data,setData]=useState(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(null);
  const loadAll=useCallback(async()=>{
    setLoading(true);setError(null);
    try{setData(await apiRequest(`/brand/my-work?limit=${PAGE_LIMIT}`,{auth:true}));}
    catch(e){setError(e);}finally{setLoading(false);}
  },[]);
  useEffect(()=>{loadAll();},[loadAll]);
  useWarrantyClaimLive(loadAll,null,'brand_admin');
  const goPage=async(key,nextPage)=>{
    try{
      const res=await apiRequest(`/brand/my-work?section=${key}&page=${nextPage}&limit=${PAGE_LIMIT}`,{auth:true});
      if(res?.data) setData(prev=>prev?{...prev,sections:{...prev.sections,[key]:res.data},counts:{...prev.counts,[key]:res.data.total}}:prev);
    }catch(e){setError(e);}
  };
  return <div className="min-h-screen bg-slate-100 flex"><Sidebar/><main className="flex-1 ml-64 min-w-0"><Topbar title="My Work" subtitle="Your tickets, customer contacts and callbacks"/><div className="p-5 space-y-5">{error&&<p role="alert">{error.message}</p>}{loading&&<p>Loading work…</p>}<div className="flex justify-end"><button onClick={loadAll} className="text-xs text-blue-900">Refresh work</button></div>{Object.entries(titles).map(([key,title])=>{const sec=data?.sections?.[key];const total=data?.counts?.[key]??0;const page=sec?.page||1;const totalPages=sec?.totalPages||1;return <section key={key} className="rounded-2xl border bg-white p-5"><h2 className="font-bold text-sm">{title} <span className="text-blue-900" data-testid={`work-count-${key}`}>{total}</span></h2><ul className="divide-y mt-3">{sec?.items.map(c=><li key={c.id} className="py-3 text-xs"><Link to={`/brand-admin/tickets/${c.id}`} className="text-blue-900 font-bold underline">{c.humanId}</Link><p>{c.productName} · {c.issueName} · {c.status} · {c.priority}</p>{key==='contacts'&&c.contactRequests.map(r=><p key={r.id}>{r.reason}</p>)}{key==='callbacks'&&c.callbacks.map(r=><p key={r.id}>{formatDateTime(r.dueAt)} · {r.remarks}</p>)}</li>)}</ul>{total===0&&<p className="text-xs text-slate-500 mt-3">No work in this list.</p>}{totalPages>1&&<div className="mt-3 pt-3 border-t flex items-center justify-between text-xs text-slate-600"><span>Showing {(page-1)*PAGE_LIMIT+1}–{Math.min(total,page*PAGE_LIMIT)} of {total}</span><div className="flex items-center gap-2"><button type="button" disabled={page<=1} onClick={()=>goPage(key,page-1)} className="px-2.5 py-1 rounded border bg-white disabled:opacity-40">Previous</button><span>Page {page} of {totalPages}</span><button type="button" disabled={page>=totalPages} onClick={()=>goPage(key,page+1)} className="px-2.5 py-1 rounded border bg-white disabled:opacity-40">Next</button></div></div>}</section>;})}</div></main></div>;
}
