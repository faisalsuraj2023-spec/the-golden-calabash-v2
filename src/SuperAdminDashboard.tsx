import {useCallback,useEffect,useState} from "react";
import {supabase} from "./supabase";
import FinanceDashboard from "./FinanceDashboard";
import {ShieldCheck,LogOut,RefreshCw,Users,KeyRound,ClipboardList,LockKeyhole,UserCog,WalletCards,ChefHat,Truck,ShoppingBag} from "lucide-react";
import Swal from "sweetalert2";

type Role={role_key:string;display_name:string;description:string};
type Permission={permission_key:string;module:string;description:string};
type Audit={id:string;action:string;resource_type:string;resource_id:string|null;created_at:string;reason:string|null};
type Account={user_id:string;email:string;full_name:string;role:string;created_at:string};

const BASE=import.meta.env.BASE_URL;

export default function SuperAdminDashboard(){
 const [session,setSession]=useState<any>(null);
 const [adminName,setAdminName]=useState("Faisal");
 const [email,setEmail]=useState("");
 const [password,setPassword]=useState("");
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [authorized,setAuthorized]=useState(false);
 const [error,setError]=useState("");
 const [roles,setRoles]=useState<Role[]>([]);
 const [permissions,setPermissions]=useState<Permission[]>([]);
 const [logs,setLogs]=useState<Audit[]>([]);
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [roleDraft,setRoleDraft]=useState<Record<string,string>>({});
 const [savingRole,setSavingRole]=useState<string|null>(null);
 const [activeSection,setActiveSection]=useState("foundation");
 const [kitchenName,setKitchenName]=useState("");
 const [kitchenUsername,setKitchenUsername]=useState("");
 const [kitchenPassword,setKitchenPassword]=useState("");
 const [creatingKitchen,setCreatingKitchen]=useState(false);
 const goToSection=(section:string)=>{setActiveSection(section);document.getElementById(section)?.scrollIntoView({behavior:"smooth",block:"start"});};

 const checkAccess=useCallback(async(user:any)=>{
  if(!supabase||!user){setAuthorized(false);return false;}
  const {data,error}=await supabase.from("user_roles").select("role").eq("user_id",user.id).maybeSingle();
  if(error){setError(error.message);setAuthorized(false);return false;}
  const ok=data?.role==="super_admin";
  setAuthorized(ok);
  if(!ok)setError("Super Admin access is restricted. This account has not been assigned the super_admin role.");
  return ok;
 },[]);

 const loadFoundation=useCallback(async()=>{
  const client=supabase;
  if(!client)return;
  const [profile,r,p,a,u]=await Promise.all([
   client.auth.getUser().then(({data})=>client.from("profiles").select("full_name").eq("id",data.user?.id||"").maybeSingle()),
   client.from("app_roles").select("role_key,display_name,description").order("display_name"),
   client.from("app_permissions").select("permission_key,module,description").order("module").order("permission_key"),
   client.from("audit_logs").select("id,action,resource_type,resource_id,created_at,reason").order("created_at",{ascending:false}).limit(8),
   client.rpc("list_role_management_accounts")
  ]);
  if(profile.data?.full_name)setAdminName(profile.data.full_name);
  if(r.error)setError(r.error.message);else setRoles((r.data||[]) as Role[]);
  if(p.error)setError(p.error.message);else setPermissions((p.data||[]) as Permission[]);
  if(a.error)setError(a.error.message);else setLogs((a.data||[]) as Audit[]);
  if(u.error)setError(u.error.message);else setAccounts((u.data||[]) as Account[]);
 },[]);

 useEffect(()=>{
  let active=true;
  if(!supabase){setLoading(false);setError("The V2 database is not configured.");return;}
  supabase.auth.getSession().then(async({data})=>{
   if(!active)return;
   setSession(data.session);
   if(data.session){const ok=await checkAccess(data.session.user);if(ok&&active)await loadFoundation();}
   setLoading(false);
  });
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,s)=>{
   setSession(s);
   if(!s){setAuthorized(false);setRoles([]);setPermissions([]);setLogs([]);setAccounts([]);setRoleDraft({});}
   else{setTimeout(async()=>{if(!active)return;const ok=await checkAccess(s.user);if(ok&&active)await loadFoundation();},0);}
  });
  return()=>{active=false;subscription.unsubscribe();};
 },[checkAccess,loadFoundation]);

 const signIn=async(e:any)=>{
  e.preventDefault();
  if(!supabase)return;
  setBusy(true);setError("");
  const {data,error}=await supabase.auth.signInWithPassword({email:email.trim().toLowerCase(),password});
  if(error)setError(error.message);
  else{
   setSession(data.session);
   const ok=await checkAccess(data.user);
   if(ok)await loadFoundation();
   else await supabase.auth.signOut();
  }
  setBusy(false);
 };
 const saveRole=async(account:Account)=>{
  if(!supabase)return;
  const nextRole=roleDraft[account.user_id]??account.role;
  if(nextRole===account.role)return;
  const confirmation=await Swal.fire({icon:"warning",title:"Change account role?",text:`This will change access for ${account.email||account.user_id} to ${roles.find(r=>r.role_key===nextRole)?.display_name||nextRole}.`,showCancelButton:true,confirmButtonText:"Save role",confirmButtonColor:"#8d2438"});
  if(!confirmation.isConfirmed)return;
  setSavingRole(account.user_id);
  const{error}=await supabase.rpc("assign_role_management_account",{p_user_id:account.user_id,p_role_key:nextRole});
  if(error){
   await Swal.fire({icon:"error",title:"Role update failed",text:error.message});
   setSavingRole(null);
   return;
  }
  await loadFoundation();
  setRoleDraft(old=>({...old,[account.user_id]:nextRole}));
  setSavingRole(null);
  await Swal.fire({toast:true,position:"top-end",timer:2200,showConfirmButton:false,icon:"success",title:"Account role updated"});
 };
 const createKitchenAccount=async(e:any)=>{e.preventDefault();if(!supabase)return;setCreatingKitchen(true);const{data,error}=await supabase.functions.invoke("create-kitchen-staff",{body:{full_name:kitchenName,username:kitchenUsername,password:kitchenPassword}});setCreatingKitchen(false);if(error||data?.error){await Swal.fire({icon:"error",title:"Could not create kitchen account",text:data?.error||error?.message||"Please try again."});return;}setKitchenName("");setKitchenUsername("");setKitchenPassword("");await loadFoundation();await Swal.fire({icon:"success",title:"Kitchen staff account created",html:`Username: <b>${data.username}</b><br/>The staff member can now sign in with this username and their password.`});};
 const signOut=async()=>{await supabase?.auth.signOut();location.href=BASE;};

 if(loading)return <div className="admin-gate"><p>Checking Super Admin permissions…</p></div>;
 if(!session||!authorized)return <div className="admin-gate"><form className="admin-login" onSubmit={signIn}>
  <div className="admin-shield"><ShieldCheck size={30}/></div>
  <small>THE GOLDEN CALABASH · SUPER ADMIN</small>
  <h1>Secure control centre</h1>
  <p>Sign in with the account that has been explicitly assigned the Super Admin role.</p>
  <label>Email address<input type="email" required autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Super Admin email"/></label>
  <label>Password<input type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your password"/></label>
  {error&&<div className="admin-error">{error}</div>}
  <button className="admin-primary" disabled={busy}>{busy?"Checking…":"Sign in securely"}</button>
  <a href={BASE}>← Return to restaurant website</a>
  <a href={BASE+"admin"}>Administrator workspace</a>
 </form></div>;

 return <div className="admin-shell">
  <aside className="admin-side">
   <div className="admin-brand"><ShieldCheck/><span>GOLDEN CALABASH<small>SUPER ADMIN</small></span></div>
   <div className="admin-side-label">RESTAURANT OPERATIONS</div>
   <button onClick={()=>{location.href=BASE+"admin?view=Orders";}}><ShoppingBag/>Orders</button>
   <button onClick={()=>{location.href=BASE+"admin?view=Kitchen";}}><ChefHat/>Kitchen</button>
   <button onClick={()=>{location.href=BASE+"admin?view=Delivery";}}><Truck/>Delivery</button>
   <div className="admin-side-label">MANAGEMENT & FINANCE</div>
   <button className={activeSection==="foundation"?"active":""} onClick={()=>goToSection("foundation")}><LockKeyhole/>Foundation & Security</button>
   <button className={activeSection==="account-roles"?"active":""} onClick={()=>goToSection("account-roles")}><UserCog/>Account Role Management</button>
   <button className={activeSection==="finance"?"active":""} onClick={()=>goToSection("finance")}><WalletCards/>Finance / Financial Accountant</button>
   <div className="admin-side-bottom"><a href={BASE}>View customer website</a><button onClick={signOut}><LogOut/>Sign out</button></div>
  </aside>
  <main className="admin-content">
   <header className="admin-top"><div><small>PLATFORM GOVERNANCE · {adminName}</small><h1>Welcome, {adminName}</h1></div><div className="admin-top-actions"><button onClick={loadFoundation}><RefreshCw size={16}/> Refresh</button><button onClick={signOut}><LogOut size={16}/> Sign out</button></div></header>
   {error&&<p className="admin-error">{error}</p>}
   <section className="admin-metrics" id="foundation">
    <article><small>Registered roles</small><strong>{roles.length}</strong></article>
    <article><small>Permission keys</small><strong>{permissions.length}</strong></article>
    <article><small>Recent audit events</small><strong>{logs.length}</strong></article>
   </section>
   <section className="admin-orders">
    <div className="admin-section-head"><div><h2><Users size={18}/> Role catalogue</h2><p>Roles currently registered in the platform.</p></div></div>
    {roles.map(r=><article className="admin-order-card" key={r.role_key}><div className="admin-order-head"><b>{r.display_name}</b><strong>{r.role_key}</strong></div><p>{r.description}</p></article>)}
   </section>
   <section className="admin-orders" id="account-roles">
    <div className="admin-section-head"><div><h2><UserCog size={18}/> Account role management</h2><p>Assign access to registered accounts. Super Admin assignment is reserved for secure owner provisioning.</p></div><span>{accounts.length} accounts</span></div>
    <form className="kitchen-account-form" onSubmit={createKitchenAccount}><h3>Create Kitchen Staff Login</h3><p>Create a separate username-and-password account. No Gmail address is needed for the staff member.</p><label>Staff member name<input required minLength={2} maxLength={80} value={kitchenName} onChange={e=>setKitchenName(e.target.value)} placeholder="e.g. Musa Ibrahim"/></label><label>Username<input required minLength={3} maxLength={24} pattern="[a-zA-Z0-9][a-zA-Z0-9._-]{2,23}" value={kitchenUsername} onChange={e=>setKitchenUsername(e.target.value.toLowerCase())} placeholder="e.g. kitchen01"/></label><label>Temporary password<input required minLength={10} type="password" autoComplete="new-password" value={kitchenPassword} onChange={e=>setKitchenPassword(e.target.value)} placeholder="At least 10 characters"/></label><small>Give the password directly to the staff member and ask them not to share it.</small><button disabled={creatingKitchen}>{creatingKitchen?"Creating account…":"Create Kitchen Staff Account"}</button></form>\n    {accounts.length===0?<div className="admin-empty"><Users size={26}/><p>No registered accounts were returned.</p></div>:accounts.map(account=><article className="admin-order-card" key={account.user_id}>
     <div className="admin-order-head"><div><b>{account.full_name||"Registered account"}</b><small>{account.email||"No email address"} · Joined {new Date(account.created_at).toLocaleDateString("en-NG")}</small></div><strong>{account.role.replace(/_/g," ")}</strong></div>
     <div className="super-role-controls">
      <select aria-label={`Role for ${account.email||account.user_id}`} value={roleDraft[account.user_id]??account.role} onChange={e=>setRoleDraft(old=>({...old,[account.user_id]:e.target.value}))}>
       {account.role==="super_admin"&&<option value="super_admin">Super Admin (protected)</option>}{roles.filter(r=>r.role_key!=="super_admin").map(r=><option key={r.role_key} value={r.role_key}>{r.display_name}</option>)}
      </select>
      <button disabled={savingRole===account.user_id||(roleDraft[account.user_id]??account.role)===account.role} onClick={()=>saveRole(account)}>{savingRole===account.user_id?"Saving…":"Save role"}</button>
     </div>
    </article>)}
   </section>
   <section className="admin-orders" id="finance">
    <div className="admin-section-head"><div><h2><WalletCards size={18}/> Finance & Financial Accountant</h2><p>Payment management and bank-transfer verification, within the Super Admin workspace.</p></div></div>
    <FinanceDashboard embedded/>
   </section>
   <section className="admin-orders">
    <div className="admin-section-head"><div><h2><KeyRound size={18}/> Permission catalogue</h2><p>Backend permission identifiers prepared for the next modules.</p></div></div>
    {permissions.map(p=><article className="admin-order-card" key={p.permission_key}><div className="admin-order-head"><b>{p.permission_key}</b><strong>{p.module}</strong></div><p>{p.description}</p></article>)}
   </section>
   <section className="admin-orders">
    <div className="admin-section-head"><div><h2><ClipboardList size={18}/> Latest audit activity</h2><p>Role changes are automatically recorded. Other sensitive actions will be connected in later phases.</p></div></div>
    {logs.length?logs.map(l=><article className="admin-order-card" key={l.id}><div className="admin-order-head"><b>{l.action}</b><small>{new Date(l.created_at).toLocaleString("en-NG")}</small></div><p>{l.resource_type} · {l.resource_id||"—"} {l.reason? "· "+l.reason:""}</p></article>):<div className="admin-empty"><ClipboardList size={26}/><p>No audit events recorded yet.</p></div>}
   </section>
   <footer className="admin-foot"><ShieldCheck size={14}/> Super Admin access is verified from the database on sign-in.</footer>
  </main>
 </div>;
}
