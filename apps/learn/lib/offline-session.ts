import type {AuthUser} from "@peebee/shared";
export const LEARN_TOKEN_KEY="peebee_learn_token";
const VERIFIED_KEY="peebee_learn_verified_offline_session_v2";
function tokenSubject():{sub:string;exp:number}|null{
  if(typeof window==="undefined")return null;
  try{
    const token=localStorage.getItem(LEARN_TOKEN_KEY);if(!token)return null;
    const encoded=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
    const claims=JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length/4)*4,"=")));
    return typeof claims.sub==="string"&&typeof claims.exp==="number"&&claims.exp*1000>Date.now()?{sub:claims.sub,exp:claims.exp}:null;
  }catch{return null;}
}
export function rememberOfflineSession(user:AuthUser){
  try{
    const claims=tokenSubject();
    if(!claims||claims.sub!==user.id||user.role==="admin"||(!user.phoneVerifiedAt&&!user.emailVerifiedAt))return;
    // Store the minimum shell identity, never phone/email, wallet or full profile.
    const minimal:AuthUser={id:user.id,name:"Learner",role:user.role,status:user.status,accountCode:null,phone:null,email:null,phoneVerifiedAt:user.phoneVerifiedAt,emailVerifiedAt:user.emailVerifiedAt,defaultMatchingMode:null,passwordSet:user.passwordSet,adminRole:null,forcePasswordChange:false,hasProfilePhoto:false};
    localStorage.setItem(VERIFIED_KEY,JSON.stringify({user:minimal,until:Math.min(claims.exp*1000,Date.now()+24*3600*1000)}));
  }catch{/* disabled storage */}
}
export function verifiedOfflineUser():AuthUser|null{
  try{
    const claims=tokenSubject(),stored=JSON.parse(localStorage.getItem(VERIFIED_KEY)||"null");
    if(!claims||stored?.user?.id!==claims.sub||typeof stored.until!=="number"||stored.until<=Date.now())return null;
    return stored.user as AuthUser;
  }catch{return null;}
}
export const currentOfflineViewer=()=>verifiedOfflineUser()?.id??null;
export function clearOfflineSession(){try{localStorage.removeItem(VERIFIED_KEY);}catch{}}
