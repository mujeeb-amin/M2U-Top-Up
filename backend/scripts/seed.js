import { prisma } from '../src/infrastructure/database/prisma.js';
import { passwordHash } from '../src/business.js';
const email=process.env.ADMIN_EMAIL, password=process.env.ADMIN_PASSWORD;
try {
 if(!email||!password||password.length<12)throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) in PowerShell');
 await prisma.user.upsert({where:{email:email.toLowerCase()},update:{},create:{email:email.toLowerCase(),name:'Administrator',passwordHash:passwordHash(password),role:'ADMIN'}});
 for(const name of ['AWCC','Roshan','Etisalat','Atoma','Salaam'])await prisma.network.upsert({where:{code:name.toUpperCase()},update:{},create:{name,code:name.toUpperCase()}});
 await prisma.branch.upsert({where:{code:'HQ'},update:{},create:{code:'HQ',name:'Central company'}});
 console.log('Seed complete; existing passwords unchanged.');
} finally {await prisma.$disconnect();}
