import "server-only";
import { getAdminServices } from "./firebaseAdmin";
import { RequestInputError, sessionRestricted, transientStoreFailure } from "./secureRequest";

export const validUser = (v:unknown): v is string => typeof v==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
export const validId = (v:unknown): v is string => typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
export const validRevision = (v:unknown): v is string => typeof v==="string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
export const isAdmin = (uid:string) => validUser(uid) && (process.env.ADMIN_ALLOWED_UIDS??"").split(",").map(x=>x.trim()).includes(uid);
export class FinanceError extends Error {
  constructor(public status:number, message:string){ super(message); }
}
export function check(condition:unknown, status=409, message="Financial record requires review."): asserts condition {
  if(!condition) throw new FinanceError(status,message);
}
export function result(data:object, status=200){
  return Response.json({...data,checkoutEnabled:false},{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
export function failure(e:unknown){
  if(e instanceof FinanceError || e instanceof RequestInputError) return result({error:e.message},e.status);
  if (transientStoreFailure(e)) {
    const response=result({error:"Request interrupted. Refresh the record before retrying."},503);
    response.headers.set("Retry-After","5");
    return response;
  }
  return result({error:"Financial service unavailable."},503);
}
export function fields(d:Record<string,unknown>, names:string[]){
  check(Object.keys(d).length===names.length && names.every(k=>Object.hasOwn(d,k)),400,"Invalid fields.");
}
export type Session={uid:string;authTime:number};
export async function authenticate(request:Request){
  const header=request.headers.get("authorization");
  check(header?.startsWith("Bearer ") && header.length<=16384,401,"Sign in first.");
  const {adminDb:db,adminAuth}=getAdminServices();
  const t=await adminAuth.verifyIdToken(header!.slice(7),true).catch(()=>null);
  check(t && validUser(t.uid) && t.email_verified===true && Number.isSafeInteger(t.auth_time) &&
    t.auth_time>0 && t.auth_time<=Date.now()/1000+60,403,"Verified session required.");
  return {db,uid:t.uid,authTime:t.auth_time};
}
export async function authorize(tx:FirebaseFirestore.Transaction,db:FirebaseFirestore.Firestore,s:Session,admin=false,recent=false) {
  const access=(await tx.get(db.collection("accountRestrictions").doc(s.uid))).data();
  const age=Date.now()/1000-s.authTime;
  check(validUser(s.uid) && Number.isSafeInteger(s.authTime) && s.authTime>0 && age>=-60 &&
        !sessionRestricted(access,s.authTime) && (!(admin||recent)||age<=900),403,"Sign in again or check access.");
  if(admin){check(isAdmin(s.uid),403,"Administrator required.");return "admin";}
  const role=(await tx.get(db.collection("users").doc(s.uid))).data()?.role;
  check(["tenant","landlord","service_provider"].includes(role),403,"Account access required.");
  return role as string;
}
export function controlsEnabled(){
  return process.env.NODE_ENV==="production" && process.env.PAYMENT_REVIEW_ENABLED==="true" &&
    process.env.PAYMENT_LIVE_ENABLED==="false";
}
