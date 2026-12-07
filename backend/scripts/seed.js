import { prisma } from '../src/infrastructure/database/prisma.js';
import { passwordHash } from '../src/business.js';
const email=process.env.ADMIN_EMAIL, password=process.env.ADMIN_PASSWORD;
try {
 if(!email||!password||password.length<12)throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) in PowerShell');
 const demo=String(process.env.DEMO_MODE??'').toLowerCase()==='true';
 if(demo){
  const target=new URL(process.env.DATABASE_URL??'');
  const database=decodeURIComponent(target.pathname.slice(1));
  const localDemo=database.startsWith('m2u_topup_demo_')&&['localhost','127.0.0.1','::1'].includes(target.hostname);
  const neonDemo=target.hostname.endsWith('.neon.tech')&&process.env.DEMO_SEED_CONFIRM_DATABASE===database;
  if(!localDemo&&!neonDemo)throw new Error('Refusing demo seed: use an isolated local m2u_topup_demo_* database or a Neon database whose name matches DEMO_SEED_CONFIRM_DATABASE.');
  if(process.env.DEMO_ALLOWED_EMAIL?.trim().toLowerCase()!==email.trim().toLowerCase())throw new Error('ADMIN_EMAIL must match DEMO_ALLOWED_EMAIL.');
 }
 await prisma.user.upsert({where:{email:email.toLowerCase()},update:demo?{name:'Demo Administrator',passwordHash:passwordHash(password),role:'ADMIN',active:true,registrationStatus:'APPROVED',permissions:[],permissionsConfigured:false}:{},create:{email:email.toLowerCase(),name:demo?'Demo Administrator':'Administrator',passwordHash:passwordHash(password),role:'ADMIN'}});
 const networks=demo?['DemoTel','DemoConnect']:['AWCC','Roshan','Etisalat','Atoma','Salaam'];
 for(const name of networks)await prisma.network.upsert({where:{code:name.toUpperCase()},update:{},create:{name,code:name.toUpperCase()}});
 const branch=await prisma.branch.upsert({where:{code:demo?'DEMO-HQ':'HQ'},update:{},create:{code:demo?'DEMO-HQ':'HQ',name:demo?'Demo Central Office':'Central company',province:demo?'Demo Province':''}});
 if(demo){
  const demoTel=await prisma.network.findUniqueOrThrow({where:{code:'DEMOTEL'}});
  const demoConnect=await prisma.network.findUniqueOrThrow({where:{code:'DEMOCONNECT'}});
  const agency=await prisma.agency.upsert({where:{code:'DEMO-AG-01'},update:{},create:{code:'DEMO-AG-01',name:'Sample City Agency',branchId:branch.id}});
  const customerNames=['Amina Sample','Farid Example','Laila Demo'];
  for(const [index,name] of customerNames.entries()){
   if(!await prisma.customer.findFirst({where:{name,branchId:branch.id}}))await prisma.customer.create({data:{name,branchId:branch.id,agencyId:index===2?agency.id:null,creditLimit:BigInt((index+1)*5000)}});
  }
  if(!await prisma.supplier.findFirst({where:{name:'Fictional Wholesale Co.'}}))await prisma.supplier.create({data:{name:'Fictional Wholesale Co.'}});
  if(!await prisma.employee.findFirst({where:{name:'Demo Staff Member'}}))await prisma.employee.create({data:{name:'Demo Staff Member',salary:BigInt(25000)}});
  const simNumber='DEMO-SIM-0001';
  const sim=await prisma.sim.upsert({where:{number:simNumber},update:{},create:{number:simNumber,networkId:demoTel.id}});
  if(!await prisma.package.findFirst({where:{name:'Demo 1 GB Data',networkId:demoTel.id}}))await prisma.package.create({data:{name:'Demo 1 GB Data',networkId:demoTel.id,price:BigInt(100),validity:'7 days',dataAllowance:'1 GB'}});
  if(!await prisma.package.findFirst({where:{name:'Demo Voice Bundle',networkId:demoConnect.id}}))await prisma.package.create({data:{name:'Demo Voice Bundle',networkId:demoConnect.id,price:BigInt(75),validity:'3 days',dataAllowance:'Voice sample'}});
  if(!await prisma.stock.findFirst({where:{code:'DEMO-STOCK-001'}}))await prisma.stock.create({data:{code:'DEMO-STOCK-001',simId:sim.id,branchId:branch.id,agencyId:agency.id,available:BigInt(120),reserved:BigInt(0),value:BigInt(12000)}});
 }
 console.log(demo?'Fictional demo seed complete; demo account password set from private environment.':'Seed complete; existing passwords unchanged.');
} finally {await prisma.$disconnect();}
