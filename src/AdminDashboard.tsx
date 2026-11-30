import {useCallback,useEffect,useMemo,useState} from "react";
import {supabase} from "./supabase";
import {Activity,Bell,CheckCircle,ChefHat,ClipboardList,LogOut,RefreshCw,ShieldCheck,Truck,WalletCards} from "lucide-react";
import FinanceDashboard from "./FinanceDashboard";
import Swal from "sweetalert2";

type OrderItem={id:string;product_name:string;quantity:number;unit_price:number;line_total:number};
type Order={id:string;customer_name:string;customer_phone:string;delivery_address:string;customer_note:string|null;status:string;payment_method:string;payment_status:string;subtotal:number;delivery_fee:number;total:number;delivery_partner_name?:string|null;delivery_partner_phone?:string|null;delivery_note?:string|null;dispatched_at?:string|null;delivered_at?:string|null;created_at:string;updated_at?:string;order_items:OrderItem[]};
type StaffRole="super_admin"|"admin"|"operations_manager"|"order_manager"|"kitchen_staff"|"finance_manager";
const BASE=import.meta.env.BASE_URL;
const money=(n:number)=>"₦"+Number(n||0).toLocaleString("en-NG");
const nextStatuses:Record<string,string[]>={pending_approval:["approved","rejected","cancelled"],approved:["preparing","cancelled"],preparing:["ready","cancelled"],ready:["out_for_delivery","cancelled"],out_for_delivery:["delivered","cancelled"],delivered:[],rejected:[],cancelled:[]};
const roleCanViewOrders=(r:string)=>["super_admin","admin","operations_manager","order_manager","kitchen_staff"].includes(r);
const roleCanManageOrders=(r:string)=>["super_admin","admin","operations_manager","order_manager"].includes(r);
const label=(s:string)=>s.replace(/_/g," ");

export default function AdminDashboard(){
 const [session,setSession]=useState<any>(null),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[authorized,setAuthorized]=useState(false),[role,setRole]=useState(""),[orders,setOrders]=useState<Order[]>([]),[tab,setTab]=useState((["Orders","Kitchen","Delivery"].includes(new URLSearchParams(location.search).get("view")||"")?new URLSearchParams(location.search).get("view")!:"Orders")),[error,setError]=useState(""),[filter,setFilter]=useState("all"),[search,setSearch]=useState(""),[deliveryDraft,setDeliveryDraft]=useState<Record<string,{name:string;phone:string;note:string}>>({});
 const canManage=roleCanManageOrders(role);
 const canChangeStatus=canManage||role==="kitchen_staff";
 const checkAccess=useCallback(async(user:any)=>{
  if(!supabase||!user){setAuthorized(false);setRole("");return false;}
  const{data,error}=await supabase.from("user_roles").select("role").eq("user_id",user.id).maybeSingle();
  if(error){setError(error.message);setAuthorized(false);return false;}
  const nextRole=String(data?.role||"customer");setRole(nextRole);
  const ok=roleCanViewOrders(nextRole)||nextRole==="finance_manager";setAuthorized(ok);if(nextRole==="finance_manager")setTab("Finance");
  if(!ok)setError("This account does not have permission to view restaurant orders.");
  return ok;
 },[]);
 const loadOrders=useCallback(async()=>{
  if(!supabase)return;
  const{data,error}=await supabase.from("orders").select("*,order_items(id,product_name,quantity,unit_price,line_total)").order("created_at",{ascending:false}).limit(100);
  if(error){setError(error.message);return;}
  setOrders((data||[]) as Order[]);setError("");
 },[]);
 useEffect(()=>{
  let active=true;
  if(!supabase){setLoading(false);setError("The V2 database is not configured.");return;}
  supabase.auth.getSession().then(async({data})=>{if(!active)return;setSession(data.session);if(data.session)await checkAccess(data.session.user);setLoading(false);});
  const{data:{subscription}}=supabase.auth.onAuthStateChange((_event,s)=>{setSession(s);if(!s){setAuthorized(false);setRole("");setOrders([]);}else{setTimeout(()=>{if(active)checkAccess(s.user);},0);}});
  return()=>{active=false;subscription.unsubscribe();};
 },[checkAccess]);
 useEffect(()=>{if(!authorized||!supabase||!roleCanViewOrders(role))return;loadOrders();const channel=supabase.channel("admin-order-operations").on("postgres_changes",{event:"*",schema:"public",table:"orders"},()=>loadOrders()).on("postgres_changes",{event:"*",schema:"public",table:"order_items"},()=>loadOrders()).subscribe();return()=>{void supabase?.removeChannel(channel);};},[authorized,loadOrders,role]);
 const signIn=async(e:any)=>{e.preventDefault();if(!supabase)return;setBusy(true);setError("");const login=email.trim().toLowerCase();const authEmail=login.includes("@")?login:(`kitchen.${login}@staff.golden-calabash.invalid`);const{data,error}=await supabase.auth.signInWithPassword({email:authEmail,password});if(error)setError("Sign-in failed. Check your email or kitchen username and password.");else{setSession(data.session);await checkAccess(data.user);}setBusy(false);};
 const signOut=async()=>{await supabase?.auth.signOut();location.href=BASE;};
 const updateStatus=async(order:Order,status:string)=>{
  if(!supabase||!canChangeStatus)return;
  const allowed=role==="kitchen_staff"?nextStatuses[order.status].filter(s=>["preparing","ready"].includes(s)):nextStatuses[order.status];
  if(!allowed.includes(status))return;
  const result=await Swal.fire({icon:"question",title:"Update order status?",text:`Order #${order.id.slice(0,8).toUpperCase()} will move from ${label(order.status)} to ${label(status)}.`,showCancelButton:true,confirmButtonText:"Confirm update",confirmButtonColor:"#8d2438"});
  if(!result.isConfirmed)return;
  const now=new Date().toISOString();const changes:Record<string,any>={status,updated_at:now};if(status==="out_for_delivery")changes.dispatched_at=now;if(status==="delivered")changes.delivered_at=now;const{error}=await supabase.from("orders").update(changes).eq("id",order.id);
  if(error){await Swal.fire({icon:"error",title:"Update failed",text:error.message});return;}
  await loadOrders();Swal.fire({toast:true,position:"top-end",timer:1800,showConfirmButton:false,icon:"success",title:"Order status updated"});
 };
 const saveDelivery=async(order:Order)=>{
  if(!supabase||!canManage)return;const d=deliveryDraft[order.id]||{name:order.delivery_partner_name||"",phone:order.delivery_partner_phone||"",note:order.delivery_note||""};
  const{error}=await supabase.from("orders").update({delivery_partner_name:d.name.trim()||null,delivery_partner_phone:d.phone.trim()||null,delivery_note:d.note.trim()||null,updated_at:new Date().toISOString()}).eq("id",order.id);
  if(error){await Swal.fire({icon:"error",title:"Could not save delivery details",text:error.message});return;}await loadOrders();Swal.fire({toast:true,position:"top-end",timer:1700,showConfirmButton:false,icon:"success",title:"Delivery assignment saved"});
 };
 const verifyPayment=async(order:Order)=>{
  if(!supabase||!session?.user||!["admin","super_admin"].includes(role))return;
  const{data:payment,error:lookupError}=await supabase.from("payments").select("id").eq("order_id",order.id).eq("method","bank_transfer").eq("status","pending").maybeSingle();
  if(lookupError||!payment){await Swal.fire({icon:"error",title:"Payment record not found",text:lookupError?.message||"No pending bank-transfer record exists for this order."});return;}
  const result=await Swal.fire({icon:"warning",title:"Confirm bank transfer?",text:"Only confirm after checking that the full amount has arrived in the restaurant bank account.",showCancelButton:true,confirmButtonText:"Yes, payment received",confirmButtonColor:"#8d2438"});
  if(!result.isConfirmed)return;
  const{error}=await supabase.rpc("verify_bank_transfer_payment",{p_payment_id:payment.id});
  if(error){await Swal.fire({icon:"error",title:"Payment verification failed",text:error.message});return;}
  await loadOrders();Swal.fire({icon:"success",title:"Payment marked as received"});
 };
 const visible=useMemo(()=>orders.filter(o=>(filter==="all"||o.status===filter)&&[o.id,o.customer_name,o.customer_phone,o.delivery_address,o.delivery_partner_name||""].join(" ").toLowerCase().includes(search.toLowerCase())).filter(o=>tab==="Delivery"?["ready","out_for_delivery"].includes(o.status):tab==="Kitchen"?["approved","preparing","ready"].includes(o.status):true),[orders,filter,search,tab]);
 if(loading)return <div className="admin-gate"><p>Checking secure staff access…</p></div>;
 if(!session||!authorized)return <div className="admin-gate"><form className="admin-login" onSubmit={signIn}><div className="admin-shield"><ShieldCheck size={30}/></div><small>THE GOLDEN CALABASH · PRIVATE WORKSPACE</small><h1>Staff sign in</h1><p>This workspace is restricted to approved restaurant staff.</p><label>Email or Kitchen Staff username<input type="text" required autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Email address or kitchen username"/></label><label>Password<input type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your password"/></label>{error&&<div className="admin-error">{error}</div>}<button className="admin-primary" disabled={busy}>{busy?"Checking…":"Sign in"}</button><a href={BASE}>← Return to restaurant website</a></form></div>;
 const pending=orders.filter(o=>o.status==="pending_approval").length,active=orders.filter(o=>!["delivered","rejected","cancelled"].includes(o.status)).length,revenue=orders.filter(o=>o.payment_status==="paid").reduce((n,o)=>n+Number(o.total),0);
 return <div className="admin-shell"><aside className="admin-side"><div className="admin-brand"><ShieldCheck/><span>GOLDEN CALABASH<small>PRIVATE STAFF WORKSPACE</small></span></div><div className="admin-side-label">RESTAURANT OPERATIONS</div>{role==="super_admin"&&<a className="admin-super-back" href={BASE+"super-admin"}>← Super Admin menu</a>}{role!=="finance_manager"&&<><button className={tab==="Orders"?"active":""} onClick={()=>setTab("Orders")}><ClipboardList/>Orders <b>{pending}</b></button><button className={tab==="Kitchen"?"active":""} onClick={()=>{setTab("Kitchen");setFilter("all");}}><ChefHat/>Kitchen</button><button className={tab==="Delivery"?"active":""} onClick={()=>{setTab("Delivery");setFilter("all");}}><Truck/>Delivery</button></>}{["finance_manager","admin","super_admin"].includes(role)&&<button className={tab==="Finance"?"active":""} onClick={()=>setTab("Finance")}><WalletCards/>Finance</button>}<div className="admin-side-bottom"><a href={BASE}>View customer website</a><button onClick={signOut}><LogOut/>Sign out</button></div></aside><main className="admin-content"><header className="admin-top"><div><small>ROLE: {label(role).toUpperCase()}</small><h1>{tab} management</h1></div><div className="admin-top-actions">{tab!=="Finance"&&<button onClick={loadOrders}><RefreshCw size={16}/> Refresh</button>}<button onClick={signOut}><LogOut size={16}/> Sign out</button></div></header>{tab!=="Finance"&&<section className="admin-metrics"><article><small>Orders awaiting approval</small><strong>{pending}</strong></article><article><small>Active orders</small><strong>{active}</strong></article><article><small>Confirmed payments</small><strong>{money(revenue)}</strong></article></section>}{error&&<p className="admin-error">{error}</p>}{tab==="Finance"?<FinanceDashboard embedded/>:<section className="admin-orders"><div className="admin-section-head"><div><h2>{tab}</h2><p>Live order records. New changes refresh automatically.</p></div><span>{visible.length} shown · {orders.length} total</span></div><div className="admin-order-actions"><input aria-label="Search orders" placeholder="Search customer, phone or order ID" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filter orders" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All statuses</option>{Object.keys(nextStatuses).map(s=><option key={s} value={s}>{label(s)}</option>)}</select></div>{visible.map(o=><article className="admin-order-card" key={o.id}><div className="admin-order-head"><div><b>Order #{o.id.slice(0,8).toUpperCase()}</b><small>{new Date(o.created_at).toLocaleString("en-NG")}</small></div><strong>{money(Number(o.total))}</strong></div><div className="admin-customer"><b>{o.customer_name}</b><span>{o.customer_phone}</span><span>{o.delivery_address}</span>{o.customer_note&&<em>Note: {o.customer_note}</em>}</div><div className="admin-order-items">{o.order_items?.map(i=><span key={i.id}>{i.quantity} × {i.product_name} · {money(Number(i.line_total))}</span>)}</div><div className="admin-order-foot"><span>Payment: {label(o.payment_method)} · {label(o.payment_status)}</span><span>Status: {label(o.status)}</span></div>{tab==="Delivery"&&<div className="admin-delivery-box"><b>Delivery assignment</b><input aria-label="Delivery partner name" placeholder="Rider / delivery partner name" value={(deliveryDraft[o.id]?.name??o.delivery_partner_name) || ""} onChange={e=>setDeliveryDraft(old=>({...old,[o.id]:{name:e.target.value,phone:old[o.id]?.phone??o.delivery_partner_phone??"",note:old[o.id]?.note??o.delivery_note??""}}))}/><input aria-label="Delivery partner phone" placeholder="Delivery partner phone" value={(deliveryDraft[o.id]?.phone??o.delivery_partner_phone)||""} onChange={e=>setDeliveryDraft(old=>({...old,[o.id]:{name:old[o.id]?.name??o.delivery_partner_name??"",phone:e.target.value,note:old[o.id]?.note??o.delivery_note??""}}))}/><input aria-label="Delivery instructions" placeholder="Delivery instructions (optional)" value={(deliveryDraft[o.id]?.note??o.delivery_note)||""} onChange={e=>setDeliveryDraft(old=>({...old,[o.id]:{name:old[o.id]?.name??o.delivery_partner_name??"",phone:old[o.id]?.phone??o.delivery_partner_phone??"",note:e.target.value}}))}/>{o.dispatched_at&&<small>Dispatched: {new Date(o.dispatched_at).toLocaleString("en-NG")}</small>}{o.delivered_at&&<small>Delivered: {new Date(o.delivered_at).toLocaleString("en-NG")}</small>}{canManage&&<button onClick={()=>saveDelivery(o)}>Save delivery details</button>}</div>}<div className="admin-order-actions">{canChangeStatus&&(role==="kitchen_staff"?nextStatuses[o.status].filter(s=>["preparing","ready"].includes(s)):nextStatuses[o.status])?.length>0&&<select aria-label="Advance order status" value="" onChange={e=>{const value=e.target.value;if(value)updateStatus(o,value);}}><option value="">Update status…</option>{(role==="kitchen_staff"?nextStatuses[o.status].filter(s=>["preparing","ready"].includes(s)):nextStatuses[o.status]).map(s=><option value={s} key={s}>{label(s)}</option>)}</select>}{["admin","super_admin"].includes(role)&&o.payment_method==="bank_transfer"&&o.payment_status!=="paid"&&<button onClick={()=>verifyPayment(o)}><CheckCircle size={15}/> Confirm bank payment</button>}</div></article>)}{visible.length===0&&<div className="admin-empty"><ChefHat size={30}/><p>No orders match this filter yet.</p></div>}</section>}<footer className="admin-foot"><Activity size={14}/> Supabase access policies and database lifecycle rules protect order operations.</footer></main></div>;
}
