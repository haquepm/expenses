"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type ExpenseItem = { id:string; description:string; amount:number; vendor_name?:string|null; is_verified:boolean; verified_at?:string|null; is_rejected?:boolean; rejected_at?:string|null; rejection_remarks?:string|null; expense_categories?:{name:string}|null };
type Claim = { id:string; claim_number:number; employee_id:string; expense_date:string; purpose:string; total_amount:number; status:string; profiles?:{full_name:string}|null; projects?:{name:string;site_name?:string|null}|null; receiptUrl?:string|null; expense_items?:ExpenseItem[] };
const money=(n:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(n||0);
export default function ClaimsReviewList({claims,role}:{claims:Claim[];role:string}) {
  const router=useRouter();
  const [busy,setBusy]=useState<string|null>(null);
  const [message,setMessage]=useState("");
  const [selectedMonth,setSelectedMonth]=useState(()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");});
  const monthlyClaims=useMemo(()=>claims.filter(c=>c.expense_date?.slice(0,7)===selectedMonth),[claims,selectedMonth]);
  const monthlyTotal=monthlyClaims.reduce((sum,c)=>sum+Number(c.total_amount||0),0);
  function downloadMonthlyPdf(){
    const label=new Date(selectedMonth+"-01T00:00:00").toLocaleDateString("en-IN",{month:"long",year:"numeric"});
    const esc=(v:unknown)=>String(v??"").replace(/[&<>\"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[ch]||ch));
    const rows=monthlyClaims.flatMap(c=>(c.expense_items||[]).map(item=>"<tr><td>"+esc(new Date(c.expense_date+"T00:00:00").toLocaleDateString("en-IN"))+"</td><td>"+esc(c.profiles?.full_name||"Staff")+"</td><td>"+esc(c.projects?.name||"")+"</td><td>"+esc(item.description)+"</td><td>"+esc(item.vendor_name||"—")+"</td><td class=\"num\">Rs. "+Number(item.amount||0).toLocaleString("en-IN",{maximumFractionDigits:2})+"</td></tr>")).join("");
    const win=window.open("","_blank","width=1100,height=800");
    if(!win){setMessage("Please allow pop-ups to generate the monthly PDF.");return;}
    win.document.write("<!doctype html><html><head><title>Staff Expense Entries</title><style>body{font:12px Arial;padding:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:left}.num{text-align:right}@page{size:A4 landscape;margin:12mm}</style></head><body><h1>CRESCENT CONTRACTORS</h1><h3>Staff Expense Entries · "+esc(label)+"</h3><p>Monthly Total: Rs. "+monthlyTotal.toLocaleString("en-IN",{maximumFractionDigits:2})+"</p><table><thead><tr><th>Date</th><th>Staff</th><th>Site / Project</th><th>Description</th><th>Vendor</th><th>Amount</th></tr></thead><tbody>"+(rows||"<tr><td colspan=\"6\">No entries</td></tr>")+"</tbody></table><script>window.onload=()=>window.print();</script></body></html>");
    win.document.close();
  }
  async function pmDecision(claim:Claim,decision:"approved"|"rejected") {
    const remarks=window.prompt(decision==="approved"?"Optional approval remarks":"Please enter remarks (required for rejection)");
    if(remarks===null || (decision==="rejected"&&!remarks.trim())) return;
    setBusy(claim.id);setMessage("");
    try { const result=await createClient().rpc("decide_expense_claim",{p_claim_id:claim.id,p_decision:decision,p_remarks:remarks||null}); if(result.error) throw result.error; router.refresh(); }
    catch(e){setMessage(e instanceof Error?e.message:"Unable to save PM decision.");}
    finally{setBusy(null);}
  }
  async function approveAll() {
    if (!window.confirm("Approve all claims currently awaiting PM approval for your assigned projects?")) return;
    setBusy("all"); setMessage("");
    try {
      const result = await createClient().rpc("approve_all_pm_claims");
      if (result.error) throw result.error;
      const count = Number(result.data || 0);
      setMessage(count ? count + " expense submission(s) approved and sent to Accounts." : "There are no claims awaiting PM approval.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to approve claims.");
    } finally {
      setBusy(null);
    }
  }
  async function verifyLine(item:ExpenseItem) {
    setBusy(item.id);setMessage("");
    try { const result=await createClient().rpc("verify_expense_item",{p_item_id:item.id,p_verified:true,p_remarks:null}); if(result.error) throw result.error; router.refresh(); }
    catch(e){setMessage(e instanceof Error?e.message:"Unable to verify expense line.");}
    finally{setBusy(null);}
  }
  async function rejectLine(item:ExpenseItem) {
    const remarks=window.prompt("Enter the reason for rejecting this expense. The amount will be returned to the employee's available balance.");
    if(remarks===null||!remarks.trim()) return;
    if(!window.confirm("Reject this expense of "+money(Number(item.amount))+" and return the amount to the employee's balance?")) return;
    setBusy(item.id);setMessage("");
    try { const result=await createClient().rpc("verify_expense_item",{p_item_id:item.id,p_verified:false,p_remarks:remarks.trim()}); if(result.error) throw result.error; setMessage("Expense rejected. "+money(Number(item.amount))+" returned to the employee's available balance."); router.refresh(); }
    catch(e){setMessage(e instanceof Error?e.message:"Unable to reject expense line.");}
    finally{setBusy(null);}
  }
  if(!claims.length && role!=="employee") return <div className="empty-card"><b>No claims found</b><p>New submitted expenses will appear here.</p></div>;
  if(role==="accounts") return <div className="claims-register">
    <div className="register-summary"><b>{claims.reduce((n,c)=>n+(c.expense_items?.length||0),0)} expense lines</b><span>{claims.length} claims · Accounts expense verification register</span></div>
    <div className="table-card table-scroll"><table className="claims-table"><thead><tr><th>Claim / Date</th><th>Employee</th><th>Site / Project</th><th>Expense item</th><th>Vendor</th><th>Amount</th><th>Proof</th><th>Verification</th></tr></thead><tbody>
    {claims.flatMap(c=>(c.expense_items||[]).map(item=><tr key={item.id}><td><b>EX-{String(c.claim_number).padStart(5,"0")}</b><small>{new Date(c.expense_date+"T00:00:00").toLocaleDateString("en-IN")}</small></td><td>{c.profiles?.full_name||"Employee"}</td><td>{c.projects?.name||"Project"}{c.projects?.site_name?" / "+c.projects.site_name:""}</td><td><b>{item.description}</b><small>{item.expense_categories?.name||"Uncategorised"}{c.purpose?" · "+c.purpose:""}</small></td><td>{item.vendor_name||"—"}</td><td className="amount">{money(Number(item.amount))}</td><td>{c.receiptUrl?<a className="receipt-link" href={c.receiptUrl} target="_blank" rel="noreferrer">↗ View proof</a>:"—"}</td><td>{item.is_rejected?<span className="status status-rejected_accounts">Rejected · Balance returned</span>:item.is_verified||c.status==="verified"?<span className="line-verified">✓ Verified</span>:c.status==="pending_accounts"?<div className="line-actions"><button className="verify-toggle" disabled={busy===item.id} onClick={()=>verifyLine(item)}>{busy===item.id?"Saving…":"Verify"}</button><button className="reject-btn" disabled={busy===item.id} onClick={()=>rejectLine(item)}>Reject</button></div>:<span className={"status status-"+c.status}>{c.status.replaceAll("_"," ")}</span>}{item.is_rejected&&item.rejection_remarks&&<small>Reason: {item.rejection_remarks}</small>}</td></tr>))}
    </tbody></table></div>{message&&<p className="error">{message}</p>}
    <p className="register-note">Each expense line can be verified or rejected separately. Rejected amounts are immediately restored to the employee’s available advance balance.</p>
  </div>;
  if(role==="project_manager") {
    const pendingCount=claims.filter(c=>c.status==="pending_pm").length;
    const statusLabel=(status:string)=>({
      pending_pm:"PM Approval Pending",
      pending_accounts:"Accounts Verification Pending",
      verified:"Verified",
      rejected_pm:"Rejected by PM",
      rejected_accounts:"Returned by Accounts"
    }[status]||status.replaceAll("_"," "));
    return <div className="claims-register">
      <div className="register-summary"><b>{claims.length} claims</b><span>{pendingCount} awaiting PM approval · Assigned projects only</span></div>
      {pendingCount>0&&<div className="bulk-approval-bar"><span>Approve all {pendingCount} pending claim(s)</span><button className="bulk-approve-button" disabled={busy!==null} onClick={approveAll}>{busy==="all"?"Approving…":"Approve All Claims"}</button></div>}
      <div className="table-card table-scroll"><table className="claims-table"><thead><tr><th>Claim</th><th>Employee</th><th>Site / Project</th><th>Expense date</th><th>Purpose</th><th>Claim total</th><th>Proof</th><th>Approval / Verification status</th></tr></thead><tbody>
      {claims.map(c=><tr key={c.id}><td><b>EX-{String(c.claim_number).padStart(5,"0")}</b><small>{c.expense_items?.length||0} line items</small></td><td>{c.profiles?.full_name||"Employee"}</td><td>{c.projects?.name||"Project"}{c.projects?.site_name?" / "+c.projects.site_name:""}</td><td>{new Date(c.expense_date+"T00:00:00").toLocaleDateString("en-IN")}</td><td>{c.purpose}</td><td className="amount">{money(Number(c.total_amount))}</td><td>{c.receiptUrl?<a className="receipt-link" href={c.receiptUrl} target="_blank" rel="noreferrer">↗ View proof</a>:"—"}</td><td><span className={"claim-status status-"+c.status}>{statusLabel(c.status)}</span></td></tr>)}
      </tbody></table></div>{message&&<p className="bulk-approval-message">{message}</p>}
    </div>;
  }
  if(role==="employee") return <div className="claims-register"><div className="register-summary"><b>Monthly expense entries</b><span>{monthlyClaims.length} submissions · Total {money(monthlyTotal)}</span></div><div className="monthly-expense-toolbar"><label htmlFor="expense-month-filter">Select month</label><input id="expense-month-filter" type="month" value={selectedMonth} onChange={e=>setSelectedMonth(e.target.value)} /><button type="button" className="bulk-approve-button" onClick={downloadMonthlyPdf}>Download Monthly PDF</button></div>{monthlyClaims.length===0?<div className="empty-card"><b>No expense entries for this month</b><p>Choose another month to view your expenses.</p></div>:<div className="table-card table-scroll"><table className="claims-table"><thead><tr><th>Date</th><th>Site / Project</th><th>Expense description</th><th>Purpose</th><th>Amount</th><th>Status</th></tr></thead><tbody>{monthlyClaims.flatMap(c=>(c.expense_items||[]).map(item=><tr key={item.id}><td>{new Date(c.expense_date+"T00:00:00").toLocaleDateString("en-IN")}</td><td>{c.projects?.name||"Project"}</td><td><b>{item.description}</b></td><td>{c.purpose}</td><td className="amount">{money(Number(item.amount))}</td><td>{c.status.replaceAll("_"," ")}</td></tr>))}</tbody></table></div>}</div>;
  return <div className="claims-list">{claims.map(c=><article className="claim-card" key={c.id}><div className="claim-top"><div><span className="claim-number">EX-{String(c.claim_number).padStart(5,"0")}</span><h3>{c.purpose}</h3><p>{c.profiles?.full_name||"Employee"} · {c.projects?.name||"Project"} · {new Date(c.expense_date+"T00:00:00").toLocaleDateString("en-IN")}</p></div><strong>{money(Number(c.total_amount))}</strong></div></article>)}</div>;
}
