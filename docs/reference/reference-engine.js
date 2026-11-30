function duty(v){const B=[[0,0,.0125],[18000,225,.015],[38000,525,.0175],[103000,1662,.035],[387000,11602,.045],[1290000,52237,.055],[3870000,194137,.07]];
 let r=B[0];for(const b of B)if(v>b[0])r=b;return Math.max(20,r[1]+(v-r[0])*r[2])}

function compStats(s){const rows=s.comps.filter(c=>+c.p>0).map(c=>{const ap=c.p*(1+(+c.adj||0)/100);return{ap,rate:c.g>0?ap/c.g:0}});
 if(!rows.length)return{n:0,med:0,rate:0};const ps=rows.map(r=>r.ap).sort((a,b)=>a-b),m=ps.length;
 const med=m%2?ps[(m-1)/2]:(ps[m/2-1]+ps[m/2])/2;const rs=rows.filter(r=>r.rate>0);
 return{n:m,med,rate:rs.length?rs.reduce((a,r)=>a+r.rate,0)/rs.length:0}}

function irr(cf){const npv=r=>cf.reduce((a,v,i)=>a+v/Math.pow(1+r,i),0);let lo=-0.99,hi=1;if(npv(lo)*npv(hi)>0)return NaN;
 for(let i=0;i<100;i++){const m=(lo+hi)/2;npv(m)>0?lo=m:hi=m}const r=(lo+hi)/2;return Math.pow(1+r,12)-1}

function calc(s,o={}){
 const P=o.purchase??+s.purchase, cs=compStats(s);
 const price=(o.price??(+s.priceOverride||cs.med))*(o.pf||1);
 const gfa=2*s.gfaEach;
 const dutyV=(+s.dutyOverride&&o.purchase==null)?+s.dutyOverride:duty(P);
 const land=P+dutyV+ +s.purchLegal+ +s.dd;
 const soft=['architect','engineers','surveyor','reports','approval','contrib','services','subdiv'].reduce((a,k)=>a+ +s[k],0);
 const base=(gfa*s.buildRate+ +s.external+ +s.extras)*(o.cf||1);
 const buildNet=base*(1+s.prelims/100)+ +s.demo;
 const hbcf=buildNet*s.hbcf/100, lsl=buildNet>=250000?buildNet*s.lsl/100:0, cont=buildNet*s.cont/100;
 const hard=buildNet+hbcf+lsl+cont;
 const mA=+s.mApprove,mB=+s.mBuild,mS=+s.mSell,T=mA+mB+mS;
 const hyr=+s.rates+ +s.landTax+ +s.insur, holding=hyr*T/12;
 const pre=land+soft+hard+holding;
 const debt=pre*s.lvr/100, eq0=pre-debt, r=s.rate/100/12;
 let e=eq0;const take=x=>{const u=Math.min(e,x);e-=u;return x-u};
 const dL=take(land),dS=take(soft+holding),dH=take(hard);
 const interest=dL*r*T+dS*r*(mA/2+mB+mS)+dH*r*(mB/2+mS);
 const fees=debt*s.estab/100, finance=interest+fees;
 const tdc=pre+finance;
 const sold=s.scenario==='Sell both'?2:1, grv=price*2, soldGRV=price*sold;
 const salesCost=soldGRV*s.agentPct/100+ +s.marketing+s.saleLegal*sold;
 const gst=Math.max(0,soldGRV-P*sold/2)/11;
 const retained=sold===1?price:0;
 const saleNet=soldGRV-salesCost-gst;
 const netRev=saleNet+retained;
 const profit=netRev-tdc;
 /* monthly cash flows for IRR */
 const cf=Array(T+1).fill(0);cf[0]-=land;
 for(let m=1;m<=T;m++){cf[m]-=hyr/12;if(m<=mA)cf[m]-=soft/Math.max(1,mA);else if(m<=mA+mB)cf[m]-=hard/Math.max(1,mB)}
 if(mA===0)cf[0]-=soft;
 cf[T]+=netRev;
 let left=eq0;const ecf=cf.map((v,i)=>{if(i===T)return 0;const need=-v;const u=Math.min(left,Math.max(0,need));left-=u;return -u});
 ecf[T]=(ecf[T]||0)+netRev-(debt+finance)-Math.min(left,Math.max(0,-(cf[T]-netRev)));
 return{P,price,cs,gfa,dutyV,land,soft,hard,buildNet,hbcf,lsl,cont,holding,finance,interest,fees,tdc,debt,eq:eq0,grv,soldGRV,salesCost,gst,retained,netRev,profit,moc:profit/tdc,mog:profit/grv,T,sold,
  roe:profit/eq0,shortfall:sold===1?tdc-saleNet:0,pirr:irr(cf),eirr:irr(ecf)}}

function solve(fn,lo,hi){for(let i=0;i<60;i++){const m=(lo+hi)/2;fn(m)>0?lo=m:hi=m}return(lo+hi)/2}

function planTests(s){const fsrMax=s.siteArea*s.maxFSR,g=2*s.gfaEach;
 return[['Dual occupancy permitted in zone',s.permit==='Permitted'?1:s.permit==='Prohibited'?-1:0,s.zone],
 ['Site area ≥ min lot',s.siteArea>=s.minLot?1:-1,s.siteArea+' / '+s.minLot+' m²'],
 ['Frontage ≥ min',s.frontage>=s.minFront?1:-1,s.frontage+' / '+s.minFront+' m'],
 ['GFA within FSR',g<=fsrMax?1:-1,Math.round(g)+' / '+Math.round(fsrMax)+' m²'],
 ['Height within limit',s.htProp<=s.maxHt?1:-1,s.htProp+' / '+s.maxHt+' m'],
 ['Subdivision lots ≥ min',s.siteArea/2>=s.minSub?1:-1,Math.round(s.siteArea/2)+' / '+s.minSub+' m²']]}

function applyProduct(s){const p=s.product;
 s.buildRate=Math.round(RATE[p.quality]*TYPEADJ[p.type]/50)*50;
 const maxEach=Math.floor(s.siteArea*s.maxFSR/2);s.gfaEach=Math.min(GFA[p.beds]+(+p.baths-2)*6,maxEach);
 s.subdiv=SUBDIV[p.title];s.extras=p.pool==='One'?POOL:p.pool==='Both'?2*POOL:0;
 s.htProp=Math.min(s.maxHt,8.5);}
