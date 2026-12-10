import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { ActivationChannel } from '@peebee/shared';
import { db, executeBatch, type DbStatement } from '../db/client.js';
import { newId } from '../lib/ids.js';
import { getPlatformEnvironment } from '../lib/settings.js';
import { merchantBusinessStatements } from '../merchants/service.js';
import { issueSessionToken as signToken } from "../security/tokens.js";
import { toAuthUser } from '../auth/serialize.js';
import { ActivationDeliveryRejected, onboardingSettings, sendActivation } from './messaging.js';
import { ResendDeliveryError } from '../verify/email-keys.js';
import { hasColumn, hasTable } from '../lib/schema.js';
import { accountCodeFor, merchantCodeFor, riderCodeFor } from '../lib/profile-codes.js';

export const normalizePhone = (value:string)=>{
  let s=value.replace(/[\s().-]/g,'');
  if(/^0[37]\d{8}$/.test(s)) s=`+256${s.slice(1)}`;
  else if(/^256\d{9}$/.test(s)) s=`+${s}`;
  return s;
};
const optionalText=(max:number)=>z.preprocess(v=>v===''?undefined:v,z.string().trim().min(1).max(max).optional());
const phone=z.preprocess(v=>typeof v==='string'&&v.trim()?normalizePhone(v):undefined,z.string().regex(/^\+[1-9]\d{7,14}$/,'Use a valid international phone number.').optional());
const profileSchema=z.object({
  businessType:z.enum(["restaurant","kitchen","street_food","bakery","juices"]).optional(),
  firstName:optionalText(60),lastName:optionalText(60),area:optionalText(120),vehicleInfo:optionalText(120),momoMsisdn:phone,altPhone:phone,
  stageAddress:optionalText(240),homeAddress:optionalText(240),stageName:optionalText(120),stageChairmanName:optionalText(120),stageChairmanContact:phone,
  emergencyContactName:optionalText(120),emergencyContactPhone:phone,
  lat:z.preprocess(v=>v===''?undefined:typeof v==='string'?Number(v):v,z.number().min(-90).max(90).optional()),
  lng:z.preprocess(v=>v===''?undefined:typeof v==='string'?Number(v):v,z.number().min(-180).max(180).optional()),
  businessName:optionalText(120),legalName:optionalText(160),description:optionalText(2000),cuisine:optionalText(120),address:optionalText(240),
  categoryId:optionalText(120),outletName:optionalText(120),openTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),closeTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  partnerRole:z.enum(['driver','owner','both']).optional(),
  needsVehicle:z.preprocess(v=>v===1||v==='1'||v==='true'||v===true?true:v===0||v==='0'||v==='false'||v===false?false:undefined,z.boolean().optional()),
  vehiclePlate:optionalText(30),vehicleMake:optionalText(60),vehicleModel:optionalText(60),
  vehicleYear:z.preprocess(v=>v===''?undefined:typeof v==='string'?Number(v):v,z.number().int().min(1980).max(2035).optional()),
  vehicleColour:optionalText(40),licenceNumber:optionalText(60),licenceExpiry:optionalText(30),
  stationBrand:optionalText(80),
  activePumps:z.preprocess(v=>v===''?undefined:typeof v==='string'?Number(v):v,z.number().int().min(1).max(100).optional()),
  managerRole:z.enum(['station_manager','supervisor','dealer']).optional(),managerPin:optionalText(10),
});
export const enrollmentSchema=z.object({
  requestId:z.string().uuid(),accountType:z.enum(['customer','rider','partner','restaurant','merchant','gas']),name:z.string().trim().min(2).max(80),
  email:z.preprocess(v=>typeof v==='string'&&v.trim()?v.trim().toLowerCase():undefined,z.string().email().max(160).optional()),phone,
  preferredChannel:z.enum(['auto','email','sms','whatsapp']).default('auto'),consent:z.literal(true),existingFuelAccount:z.boolean().optional(),profile:profileSchema.prefault({}),
}).superRefine((d,ctx)=>{
  if(d.existingFuelAccount&&(d.accountType!=='gas'||(!d.email&&!d.phone)))ctx.addIssue({code:'custom',path:['email'],message:'Enter the existing Peebee account’s verified email or phone.'});
  if(!d.email&&!d.phone)ctx.addIssue({code:'custom',path:['email'],message:'Add an email or phone number.'});
  if(d.preferredChannel==='email'&&!d.email)ctx.addIssue({code:'custom',path:['email'],message:'Email is required for email activation.'});
  if(['sms','whatsapp'].includes(d.preferredChannel)&&!d.phone)ctx.addIssue({code:'custom',path:['phone'],message:'Phone is required for this channel.'});
  if(['restaurant','merchant'].includes(d.accountType)&&!d.profile.businessName)ctx.addIssue({code:'custom',path:['profile','businessName'],message:'Business name is required.'});
  if(d.accountType==='gas'&&!d.profile.stationBrand&&!d.profile.businessName)ctx.addIssue({code:'custom',path:['profile','stationBrand'],message:'Station brand or name is required.'});
  if(d.accountType==='merchant'&&(!d.profile.categoryId||!d.profile.legalName||!d.profile.outletName||d.profile.lat==null||d.profile.lng==null))ctx.addIssue({code:'custom',path:['profile'],message:'Add legal name, category, outlet and location.'});
});
export class OnboardingError extends Error {constructor(public code:string,public status:400|403|404|409|410|429|503,message:string){super(message);}}
export function appUrl(type:string):string {
  const prod=(process.env.ENVIRONMENT??'development')!=='development';
  const values:Record<string,[string,string,string]>={
    customer:['CUSTOMER_APP_URL','https://app.peebee.online','http://localhost:3000'],
    rider:['RIDER_APP_URL','https://rider.peebee.online','http://localhost:3001'],
    restaurant:['RESTAURANT_APP_URL','https://food.peebee.online','http://localhost:3003'],
    merchant:['MERCHANT_APP_URL','https://merchant.peebee.online','http://localhost:3005'],
    partner:['PARTNER_APP_URL','https://partner.peebee.online','http://localhost:3006'],
    gas:['GAS_APP_URL','https://gas.peebee.online','http://localhost:3008'],
    agent:['SALES_APP_URL','https://sales.peebee.online','http://localhost:3007']
  };
  const [env,live,local]=values[type]??values.customer;
  return (process.env[env]??(prod?live:local)).replace(/\/$/,'');
}
export const tokenHash=(value:string)=>createHash('sha256').update(value).digest('hex');
async function fuelStationStatements(input: z.infer<typeof enrollmentSchema>, userId: string, managerId: string) {
  const p = input.profile;
  const statements: DbStatement[] = [];
  const brandName = String(p.stationBrand ?? p.businessName ?? 'Independent Fuel');
  const outletName = String(p.outletName ?? p.businessName ?? `${brandName} Station`);
  let stationId = 'fsta_independent';
  const existingStation = await db.execute({ sql: "SELECT id, status FROM fuel_stations WHERE lower(brand_name) = lower(?) LIMIT 1", args: [brandName] });
  if (existingStation.rows[0]?.id) {
    if (input.existingFuelAccount && existingStation.rows[0].status !== 'active') throw new OnboardingError('station_inactive', 409, 'This fuel station brand is inactive. Review its status before provisioning an outlet.');
    stationId = String(existingStation.rows[0].id);
  } else {
    stationId = newId('fsta');
    statements.push({
      sql: "INSERT OR IGNORE INTO fuel_stations (id, brand_name, company_name, status) VALUES (?, ?, ?, 'active')",
      args: [stationId, brandName, p.legalName ?? brandName]
    });
  }
  const outletId = newId('fout');
  const outletCode = `OUT-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  statements.push({
    sql: `INSERT INTO fuel_station_outlets (id, station_id, name, code, address, lat, lng, phone, active_pumps, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    args: [outletId, stationId, outletName, outletCode, p.address ?? null, p.lat ?? null, p.lng ?? null, input.phone ?? null, p.activePumps ?? 4]
  });
  if (await hasTable('fuel_station_managers')) {
    const mgrCode = `MGR-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const pinHash = p.managerPin ? await bcrypt.hash(String(p.managerPin), 10) : '';
    statements.push({
      sql: `INSERT INTO fuel_station_managers (id, outlet_id, user_id, manager_code, full_name, phone, pin, role, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
      args: [managerId, outletId, userId, mgrCode, input.name, input.phone ?? '', pinHash, p.managerRole ?? 'station_manager']
    });
  }
  return statements;
}

/** Staff provision a new outlet for an active, verified identity without changing its login. */
export async function enrollExistingFuelAccount(input: z.infer<typeof enrollmentSchema>, agentId: string) {
  if (input.accountType !== 'gas' || (!input.email && !input.phone)) throw new OnboardingError('invalid_body', 400, 'Enter the existing account’s verified email or phone.');
  if (!(await hasTable('fuel_stations')) || !(await hasTable('fuel_station_outlets')) || !(await hasColumn('fuel_station_managers', 'user_id'))) {
    throw new OnboardingError('fuel_onboarding_not_ready', 503, 'Fuel station setup is temporarily unavailable.');
  }
  const identity = (await db.execute({
    sql: `SELECT id FROM users WHERE (? IS NULL OR (lower(email)=? AND email_verified_at IS NOT NULL))
          AND (? IS NULL OR (phone=? AND phone_verified_at IS NOT NULL)) AND status='active'
          AND role IN ('customer','rider') AND admin_role IS NULL
          AND NOT EXISTS (SELECT 1 FROM onboarding_accounts WHERE user_id=users.id AND activated_at IS NULL)`,
    args: [input.email ?? null, input.email ?? null, input.phone ?? null, input.phone ?? null],
  })).rows[0];
  if (!identity) throw new OnboardingError('verified_account_required', 409, 'Ask the provider to verify the Peebee email or phone you entered before provisioning the station.');
  const userId = String(identity.id);
  const id = 'fmgr_' + createHash('sha256').update(agentId + ':' + input.requestId).digest('hex').slice(0, 24);
  const existing = async () => (await db.execute({ sql: 'SELECT user_id FROM fuel_station_managers WHERE id=?', args: [id] })).rows[0];
  const replay = (linkedUserId: unknown) => {
    if (linkedUserId !== userId) throw new OnboardingError('request_already_used', 409, 'Start a new registration for a different account.');
    return { id, replayed: true };
  };
  const previous = await existing();
  if (previous) return replay(previous.user_id);
  try {
    await executeBatch(await fuelStationStatements(input, userId, id));
  } catch (error) {
    const concurrent = await existing();
    if (concurrent) return replay(concurrent.user_id);
    throw error;
  }
  return { id, replayed: false };
}

export async function enroll(input:z.infer<typeof enrollmentSchema>,agentId:string,documents:Record<string,string>={}) {
  const previous=await db.execute({sql:'SELECT id FROM onboarding_accounts WHERE agent_id=? AND request_id=?',args:[agentId,input.requestId]});
  if(previous.rows[0]) return {id:String(previous.rows[0].id),replayed:true};
  const clash=await db.execute({sql:'SELECT id FROM users WHERE (? IS NOT NULL AND lower(email)=?) OR (? IS NOT NULL AND phone=?)',args:[input.email??null,input.email??null,input.phone??null,input.phone??null]});
  if(clash.rows.length) throw new OnboardingError('account_exists',409,'An account already uses these contact details. Ask the owner to sign in; no duplicate was created.');
  const p=input.profile;
  if(input.accountType==='merchant') {
    const category=await db.execute({sql:'SELECT id FROM merchant_categories WHERE id=? AND active=1',args:[p.categoryId!]});
    if(!category.rows[0]) throw new OnboardingError('invalid_category',400,'Choose an active merchant category.');
  }
  const userId=documents.userId??crypto.randomUUID(),id=newId('onb');
  const passwordHash=await bcrypt.hash(randomBytes(32).toString('base64url'),10);
  const role=input.accountType==='rider'?'rider':'customer';
  const statements:DbStatement[]=[
    {sql:'INSERT INTO users (id,name,email,phone,password_hash,role) VALUES (?,?,?,?,?,?)',args:[userId,input.name,input.email??null,input.phone??null,passwordHash,role]},
    {sql:'INSERT INTO onboarding_accounts (id,user_id,agent_id,account_type,request_id,consent_at,preferred_channel) VALUES (?,?,?,?,?,datetime(\'now\'),?)',args:[id,userId,agentId,input.accountType,input.requestId,input.preferredChannel]},
  ];
  if(await hasColumn('users','account_code')) statements.push({sql:'UPDATE users SET account_code=? WHERE id=? AND (account_code IS NULL OR account_code=\'\')',args:[accountCodeFor(userId),userId]});
  const canLinkFoodBusiness = input.accountType==='restaurant' && await hasTable('merchants') && await hasTable('merchant_outlets')
    && await hasColumn('restaurants','merchant_id') && await hasColumn('restaurants','outlet_id');
  const restaurantBusiness = canLinkFoodBusiness ? merchantBusinessStatements({
    ownerId:userId,legalName:p.businessName!,displayName:p.businessName!,businessKind:'business',
    categoryId:'mcat_restaurant',outletName:p.businessName!,phone:input.phone,address:p.address,
    lat:p.lat,lng:p.lng,environment:await getPlatformEnvironment(),
  }) : null;
  if(restaurantBusiness) {
    statements.push(...restaurantBusiness.statements);
    if(await hasColumn('merchants','merchant_code')) statements.push({sql:'UPDATE merchants SET merchant_code=? WHERE id=? AND (merchant_code IS NULL OR merchant_code=\'\')',args:[merchantCodeFor(restaurantBusiness.created.merchantId),restaurantBusiness.created.merchantId]});
  }
  if(input.accountType==='rider') {
    statements.push({
    sql:`INSERT INTO riders (user_id,first_name,last_name,area,vehicle_info,momo_msisdn,alt_phone,stage_address,home_address,stage_lat,stage_lng,stage_name,stage_chairman_name,stage_chairman_contact,emergency_contact_name,emergency_contact_phone,national_id_key,profile_photo_key)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,args:[userId,p.firstName??null,p.lastName??null,p.area??null,p.vehicleInfo??null,p.momoMsisdn??null,p.altPhone??null,p.stageAddress??null,p.homeAddress??null,p.lat??null,p.lng??null,p.stageName??null,p.stageChairmanName??null,p.stageChairmanContact??null,p.emergencyContactName??null,p.emergencyContactPhone??null,documents.riderId??null,documents.photo??null]});
    if(await hasColumn('riders','rider_code')) statements.push({sql:'UPDATE riders SET rider_code=? WHERE user_id=? AND (rider_code IS NULL OR rider_code=\'\')',args:[riderCodeFor(userId),userId]});
  }
  if(input.accountType==='restaurant') {
    const hasType=await hasColumn('restaurants','business_type');
    if(!hasType&&p.businessType&&p.businessType!=='restaurant') throw new OnboardingError('food_categories_unavailable',503,'Food categories are being enabled. Please try again shortly.');
    statements.push({sql:`INSERT INTO restaurants (id,owner_id,name,description,cuisine,phone,address,lat,lng,open_time,close_time,environment${hasType?',business_type':''}${restaurantBusiness?',merchant_id,outlet_id':''}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?${hasType?',?':''}${restaurantBusiness?',?,?':''})`,args:[newId('rst'),userId,p.businessName!,p.description??null,p.cuisine??null,input.phone??null,p.address??null,p.lat??null,p.lng??null,p.openTime??null,p.closeTime??null,await getPlatformEnvironment(),...(hasType?[p.businessType??'restaurant']:[]),...(restaurantBusiness?[restaurantBusiness.created.merchantId,restaurantBusiness.created.outletId]:[])]});
  }
  if(input.accountType==='rider'&&[p.firstName,p.lastName,p.vehicleInfo,p.stageAddress,p.homeAddress,p.stageName,p.stageChairmanName,p.stageChairmanContact,p.emergencyContactName,p.emergencyContactPhone,documents.riderId,documents.photo].every(Boolean)&&p.lat!=null&&p.lng!=null) {
    statements.push({sql:"UPDATE riders SET profile_completed_at=datetime('now') WHERE user_id=?",args:[userId]});
  }
  if(input.accountType==='merchant') {
    const business=merchantBusinessStatements({ownerId:userId,legalName:p.legalName!,displayName:p.businessName!,businessKind:'business',categoryId:p.categoryId!,outletName:p.outletName!,phone:input.phone,address:p.address,lat:p.lat,lng:p.lng,environment:await getPlatformEnvironment()});
    statements.push(...business.statements);
    if(await hasColumn('merchants','merchant_code')) statements.push({sql:'UPDATE merchants SET merchant_code=? WHERE id=? AND (merchant_code IS NULL OR merchant_code=\'\')',args:[merchantCodeFor(business.created.merchantId),business.created.merchantId]});
    if(documents.ownerId||documents.businessDocument) statements.push({sql:'UPDATE merchant_kyc_cases SET owner_id_key=?, business_document_key=? WHERE merchant_id=?',args:[documents.ownerId??null,documents.businessDocument??null,business.created.merchantId]});
  }
  if(input.accountType==='partner' && await hasTable('car_partners')) {
    const partnerRole = p.partnerRole ?? (p.needsVehicle ? 'driver' : 'owner');
    const ownerStatus = (partnerRole === 'owner' || partnerRole === 'both') ? 'pending' : 'none';
    const driverStatus = (partnerRole === 'driver' || partnerRole === 'both') ? 'pending' : 'none';
    const needsVehicle = p.needsVehicle ? 1 : 0;
    const hasNeedsCol = await hasColumn('car_partners', 'needs_vehicle');
    statements.push({
      sql: `INSERT INTO car_partners (user_id, owner_status, driver_status, id_document_key, licence_key, licence_expiry${hasNeedsCol ? ', needs_vehicle' : ''})
            VALUES (?, ?, ?, ?, ?, ?${hasNeedsCol ? ', ?' : ''})
            ON CONFLICT(user_id) DO UPDATE SET
              owner_status = CASE WHEN ? != 'none' THEN ? ELSE owner_status END,
              driver_status = CASE WHEN ? != 'none' THEN ? ELSE driver_status END`,
      args: [
        userId, ownerStatus, driverStatus,
        documents.partnerId ?? documents.ownerId ?? null,
        documents.drivingLicence ?? null,
        p.licenceExpiry ?? null,
        ...(hasNeedsCol ? [needsVehicle] : []),
        ownerStatus, ownerStatus,
        driverStatus, driverStatus,
      ]
    });
    if(p.vehiclePlate && await hasTable('vehicles') && await hasTable('vehicle_categories')) {
      const cat = await db.execute("SELECT id FROM vehicle_categories WHERE active = 1 ORDER BY sort LIMIT 1");
      const categoryId = cat.rows[0]?.id ? String(cat.rows[0].id) : 'cat_sedan';
      statements.push({
        sql: `INSERT OR IGNORE INTO vehicles (id, owner_id, category_id, plate, make, model, year, colour, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        args: [newId('veh'), userId, categoryId, String(p.vehiclePlate).toUpperCase().trim(), p.vehicleMake ?? null, p.vehicleModel ?? null, p.vehicleYear ?? null, p.vehicleColour ?? null]
      });
    }
  }
  if(input.accountType==='gas' && await hasTable('fuel_stations') && await hasTable('fuel_station_outlets')) {
    statements.push(...await fuelStationStatements(input, userId, newId('fmgr')));
  }
  try{await executeBatch(statements);}catch(error){
    const concurrent=await db.execute({sql:'SELECT id FROM onboarding_accounts WHERE agent_id=? AND request_id=?',args:[agentId,input.requestId]});
    if(concurrent.rows[0])return {id:String(concurrent.rows[0].id),replayed:true};
    if(/unique/i.test(String(error)))throw new OnboardingError('account_exists',409,'An account already uses these contact details.');
    throw error;
  }
  return {id,replayed:false};
}
export async function invite(accountId:string):Promise<{sent:boolean;channel?:string}> {
  const settings=await onboardingSettings();
  if(!settings.enabled)throw new OnboardingError('onboarding_disabled',403,'Onboarding is paused by Admin.');
  const record=await db.execute({sql:'SELECT a.*,u.name,u.email,u.phone,u.status FROM onboarding_accounts a JOIN users u ON u.id=a.user_id WHERE a.id=?',args:[accountId]});
  const a=record.rows[0];
  if(!a||a.activated_at)throw new OnboardingError('already_activated',409,'This account is already activated.');
  if(a.status!=='active')throw new OnboardingError('account_suspended',403,'This account is suspended.');
  const lock=await db.execute({sql:"UPDATE onboarding_accounts SET last_invited_at=datetime('now') WHERE id=? AND activated_at IS NULL AND (last_invited_at IS NULL OR last_invited_at <= datetime('now',?))",args:[accountId,`-${settings.resendSeconds} seconds`]});
  if(!lock.rowsAffected)throw new OnboardingError('resend_cooldown',429,`Wait ${settings.resendSeconds} seconds before sending again.`);
  const preferred=a.preferred_channel as ActivationChannel;
  const channels=preferred==='auto'?settings.channels:[preferred,...settings.channels.filter(ch=>ch!==preferred)];
  for(const channel of channels) {
    if(!settings.channels.includes(channel))continue;
    const target=channel==='email'?a.email:a.phone;
    if(!target)continue;
    const deliveryId=newId('odl');
    if(!settings.providers[channel]) {
      await db.execute({sql:"INSERT INTO onboarding_deliveries (id,account_id,channel,status,error) VALUES (?,?,?,'unavailable','Provider is not configured')",args:[deliveryId,accountId,channel]});
      continue;
    }
    const token=randomBytes(32).toString('base64url'),invitationId=newId('oin');
    await executeBatch([
      {sql:'INSERT INTO onboarding_invitations (id,account_id,token_hash,channel,expires_at) VALUES (?,?,?,?,?)',args:[invitationId,accountId,tokenHash(token),channel,new Date(Date.now()+settings.activationHours*3600000).toISOString()]},
      {sql:"INSERT INTO onboarding_deliveries (id,account_id,channel,status) VALUES (?,?,?,'sending')",args:[deliveryId,accountId,channel]},
    ]);
    try {
      await sendActivation(channel,String(target),String(a.name),`${appUrl(String(a.account_type))}/activate#token=${token}`,settings);
      await db.execute({sql:"UPDATE onboarding_deliveries SET status='sent' WHERE id=?",args:[deliveryId]});
      return {sent:true,channel};
    }catch(error){
      // Never persist provider response bodies or URLs containing activation secrets.
      // A timeout may follow a successful send: stop automatic fallback/retry.
      if(!(error instanceof ActivationDeliveryRejected)&&!(error instanceof ResendDeliveryError)) {
        await db.execute({sql:"UPDATE onboarding_deliveries SET error='Delivery outcome unknown; check with the recipient before resending' WHERE id=?",args:[deliveryId]});
        return {sent:false};
      }
      await db.execute({sql:"UPDATE onboarding_deliveries SET status='failed',error='Provider did not confirm acceptance; retry or use another channel' WHERE id=?",args:[deliveryId]});
    }
  }
  return {sent:false};
}
export async function activationPreview(token:string) {
  const r=await db.execute({sql:`SELECT i.id AS invitation_id,i.channel,i.expires_at,i.consumed_at,a.id AS account_id,a.user_id,a.account_type,a.activated_at,u.name,u.email,u.phone,u.status
    FROM onboarding_invitations i JOIN onboarding_accounts a ON a.id=i.account_id JOIN users u ON u.id=a.user_id WHERE i.token_hash=?`,args:[tokenHash(token)]});
  const a=r.rows[0];
  if(!a||a.consumed_at||a.activated_at||Date.parse(String(a.expires_at))<=Date.now())throw new OnboardingError('invalid_activation',410,'This activation link has expired or was already used. Ask your sales agent for a new link.');
  if(a.status!=='active')throw new OnboardingError('account_suspended',403,'This account is suspended.');
  return a;
}
export async function activate(token:string,password:string) {
  const a=await activationPreview(token);
  const hash=await bcrypt.hash(password,10),claim=crypto.randomUUID();
  const results=await executeBatch([
    {sql:`UPDATE onboarding_invitations SET consumed_at=datetime('now'),claim_id=? WHERE id=? AND consumed_at IS NULL AND julianday(expires_at)>julianday('now')
      AND EXISTS (SELECT 1 FROM onboarding_accounts a JOIN users u ON u.id=a.user_id WHERE a.id=account_id AND a.activated_at IS NULL AND u.status='active')`,args:[claim,a.invitation_id]},
    {sql:`UPDATE users SET password_hash=?,password_set_at=datetime('now'),sessions_valid_from=datetime('now'),updated_at=datetime('now'),
      email_verified_at=CASE WHEN ?='email' THEN datetime('now') ELSE email_verified_at END,
      phone_verified_at=CASE WHEN ? IN ('sms','whatsapp') THEN datetime('now') ELSE phone_verified_at END
      WHERE id=? AND EXISTS (SELECT 1 FROM onboarding_invitations WHERE id=? AND claim_id=?)`,args:[hash,a.channel,a.channel,a.user_id,a.invitation_id,claim]},
    {sql:"UPDATE onboarding_accounts SET activated_at=datetime('now') WHERE id=? AND EXISTS (SELECT 1 FROM onboarding_invitations WHERE id=? AND claim_id=?)",args:[a.account_id,a.invitation_id,claim]},
  ]);
  if(results[0]!==1||results[1]!==1||results[2]!==1)throw new OnboardingError('invalid_activation',410,'This activation link was already used.');
  const user=(await db.execute({sql:'SELECT * FROM users WHERE id=?',args:[a.user_id]})).rows[0];
  const role=user.role==='rider'?'rider':user.role==='admin'?'admin':'customer';
  return {token:await signToken({sub:String(user.id),role,phone:user.phone?String(user.phone):undefined}),user:toAuthUser(user),accountType:String(a.account_type),appUrl:appUrl(String(a.account_type))};
}

/** Retry unsent invitations after a provider is configured. Sent/uncertain sends
 * are excluded so the heartbeat cannot repeatedly message the same recipient.
 *
 * Start from onboarding_accounts, not from users. user_id is unique, so there
 * are at most as many accounts as users, but a join that starts at users makes
 * SQLite read every user. The partial index on unactivated accounts
 * (idx_onboarding_accounts_unactivated) then seeks that slice in created_at order.
 * The predicates are unchanged. */
export async function sweepActivationMessages():Promise<number> {
  if(!(await hasTable('onboarding_accounts')))return 0;
  const settings=await onboardingSettings();
  if(!settings.enabled||!settings.channels.some(ch=>settings.providers[ch]))return 0;
  const result=await db.execute({sql:`SELECT a.id FROM onboarding_accounts a
    WHERE a.activated_at IS NULL
      AND EXISTS (SELECT 1 FROM users u WHERE u.id=a.user_id AND u.status='active')
      AND (a.last_invited_at IS NULL OR a.last_invited_at<=datetime('now',?))
      AND NOT EXISTS (SELECT 1 FROM onboarding_deliveries d WHERE d.account_id=a.id AND d.status IN ('sent','sending'))
      AND (SELECT COUNT(*) FROM onboarding_deliveries d WHERE d.account_id=a.id AND d.status='failed')<?
      AND (a.account_type<>'agent' OR EXISTS (SELECT 1 FROM sales_agents s WHERE s.user_id=a.user_id AND s.enabled=1))
    ORDER BY a.created_at LIMIT 10`,args:[`-${settings.resendSeconds} seconds`,settings.maxAttempts]});
  let sent=0;
  for(const row of result.rows){try{if((await invite(String(row.id))).sent)sent++;}catch(error){if(!(error instanceof OnboardingError))throw error;}}
  return sent;
}
