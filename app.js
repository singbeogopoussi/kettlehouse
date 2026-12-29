const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const F=n=>Math.round(+n||0).toLocaleString('fr-FR')+' F',Q=n=>(Math.round(n*100)/100).toLocaleString('fr-FR');
const jour=(t=Date.now())=>new Date(t-4*36e5).toISOString().slice(0,10);
const H=t=>new Date(t).toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Africa/Ouagadougou'});
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const N=n=>n?'N° '+String(n).padStart(6,'0'):'';
const somme=l=>l.reduce((a,x)=>a+x.p*x.n,0);
const PAYS=['Espèces','Orange Money','Moov Money','Carte bancaire'];
let sb,me=null,D={},tab='',rayon='Cuisine',cat='Tout',search='',date=jour(),cart=[],table='',heldId=null,heldNum=null,signup=false,pick=null,ed=null,busy=false,saleId=null;
const dlg=$('#dlg');
const open_=h=>{dlg.innerHTML=h;if(!dlg.open)dlg.showModal()},close_=()=>dlg.close();
const say=m=>open_(`<p>${esc(m)}</p><div class="act"><button class="p" data-a="close">OK</button></div>`);
const warn=m=>{const w=$('#warn');w.textContent=m;w.hidden=!m};
const btn=(a,v,t,p)=>`<button class="${p?'p':''}" data-a="${a}" data-v="${esc(v)}">${t}</button>`;
const chips=(arr,cur,a)=>`<div class="chips">${arr.map(c=>btn(a,c,esc(c),c===cur)).join('')}</div>`;
const rayons=()=>`<div class="act">${['Cuisine','Boissons'].map(k=>btn('rayon',k,(k==='Cuisine'?'🍳 ':'🥤 ')+k,rayon===k)).join('')}</div>`;
const is=(...r)=>r.includes(me.role);
const ok_=r=>{if(r.error)throw r.error;return r.data};
async function run(fn){if(busy)return;busy=true;try{await fn()}catch(e){say(/fetch|network/i.test(e.message||'')?'Pas de connexion internet. Réessayez.':e.message||'Erreur')}finally{busy=false}}

/* ---------- application installable ---------- */
let invite=null;
const installee=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();invite=e});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});

/* ---------- connexion ---------- */
async function start(){
 if(!SUPABASE_URL||!SUPABASE_KEY){$('#view').textContent='Configuration manquante : remplissez le fichier config.js (voir le guide).';return}
 sb=supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
 try{D.config=ok_(await sb.from('config').select('*'));logo()}catch(e){}
 const{data}=await sb.auth.getSession();if(data.session)await enter(data.session.user);else login();
}
const logoUrl=()=>{const l=(D.config||[]).find(c=>c.id==='main')?.data?.logo;return l&&l.startsWith('data:image/')?l:'logo.jpg'};
const ticketLogo=()=>logoUrl()==='logo.jpg'?'logo-ticket.png':logoUrl();
function logo(){$('#logo').src=logoUrl()}
function login(){me=null;$('#out').hidden=true;$('#nav').innerHTML='';$('#bar').hidden=true;warn('');
 $('#view').innerHTML=`<img src="${logoUrl()}" alt="KettleHouse" style="display:block;width:100%;max-width:360px;margin:8px auto;border-radius:16px">
 <div class="act">${btn('mode','','Se connecter',!signup)}${btn('mode','new','➕ Nouveau compte',signup)}</div>
 ${signup?'<label>Nom et prénom</label><input id="nm" autocomplete="name">':''}<label>Adresse e-mail</label><input id="em" type="email" autocomplete="username"><label>Mot de passe${signup?' (8 caractères minimum)':''}</label><div style="display:flex;gap:8px"><input id="pw" type="password" autocomplete="${signup?'new':'current'}-password"><button type="button" data-a="eye" aria-pressed="false" style="white-space:nowrap">👁 Afficher</button></div>
 <div class="act">${signup?btn('signup','','Créer mon compte',1):btn('signin','','Se connecter',1)}</div>${installee()?'':`<div class="act">${btn('install','','📲 Installer l’application')}</div>`}`}
async function enter(user){
 me=ok_(await sb.from('profiles').select('*').eq('id',user.id))[0];
 $('#out').hidden=false;
 if(!me||me.role==='aucun'){$('#view').innerHTML=`<p>Compte créé, en attente de validation. L’administrateur doit vous attribuer un accès.</p><div class="act">${btn('reload','','🔄 Vérifier à nouveau',1)}</div>`;me=null;return}
 $('#who').textContent=me.nom+' · '+({vendeur:'Vendeur',manager:'Manager',admin:'Administrateur'})[me.role];
 tab=tabs()[0][0];await load();render();
}
const tabs=()=>[['caisse','🧾 Vente',['vendeur','admin']],['arret','🔒 Caisse',['vendeur','admin']],['stock','📦 Stock',['manager','admin']],['inv','📋 Inventaire',['manager','admin']],['admin','📊 Suivi',['admin']],['menu','🍽️ Menu',['admin']]].filter(t=>t[2].includes(me.role));
async function get(t,f){let q=sb.from(t).select('*');if(f)q=f(q);return ok_(await q)}
async function all(t,f){let out=[];for(let i=0;;i+=1000){const page=await get(t,q=>(f?f(q):q).range(i,i+999));out=out.concat(page);if(page.length<1000)return out}}
async function load(){
 const day=q=>q.eq('jour',date),W={config:get('config'),menu:all('menu',q=>q.order('id'))};
 if(is('vendeur','admin')){W.held=get('held');W.mine=all('sales',q=>q.eq('uid',me.id).is('closure_id',null).order('t',{ascending:false}));W.dep=get('expenses',q=>q.eq('uid',me.id).is('closure_id',null));W.clos=get('closures',q=>q.eq('uid',me.id).order('id',{ascending:false}).limit(10))}
 if(is('manager','admin')){W.stock=all('stock',q=>q.order('nom'));W.moves=get('moves',q=>q.order('id',{ascending:false}).limit(80))}
 if(is('admin')){W.sales=all('sales',q=>day(q).order('t',{ascending:false}));W.exp=get('expenses',day);W.achats=get('moves',q=>day(q).gt('cout',0));W.closday=get('closures',day);W.users=get('profiles',q=>q.order('nom'))}
 const k=Object.keys(W),v=await Promise.all(Object.values(W));k.forEach((n,i)=>D[n]=v[i]);logo();
}
async function refresh(){await load();render()}
// mise à jour automatique, sauf pendant une saisie
setInterval(()=>{const a=document.activeElement;if(me&&!busy&&!dlg.open&&!(a&&/INPUT|SELECT/.test(a.tagName))&&tab!=='inv')refresh().then(()=>warn('')).catch(()=>warn('Connexion perdue : les données affichées peuvent être anciennes.'))},20000);

/* ---------- vues ---------- */
const items=()=>D.menu.map(r=>({id:r.id,...r.data})).filter(x=>x.v).sort((a,b)=>(a.o??1e9)-(b.o??1e9));
const total=()=>cart.reduce((a,l)=>a+l.p*l.n,0);
function render(){
 if(!me)return;
 $('#nav').innerHTML=tabs().map(([k,t])=>`<button class="${tab===k?'on':''}" data-a="tab" data-v="${k}">${t}</button>`).join('');
 const n=cart.reduce((a,l)=>a+l.n,0);$('#bar').hidden=!(tab==='caisse'&&n);$('#bar').textContent=`Voir la commande (${n}) · ${F(total())}`;
 const a=document.activeElement,foc=a&&a.id==='q';
 $('#view').innerHTML=({caisse:vCaisse,arret:vArret,stock:vStock,inv:vInv,admin:vAdmin,menu:vMenu})[tab]();
 if(foc){const q=$('#q');q.focus();q.setSelectionRange(q.value.length,q.value.length)}
}
const filtered=()=>items().filter(x=>(search?true:x.r===rayon&&(cat==='Tout'||x.cat===cat))&&norm(x.nom).includes(norm(search)));
const catBar=()=>rayons()+chips(['Tout',...new Set(items().filter(x=>x.r===rayon).map(x=>x.cat))],cat,'cat');
const searchBox=()=>`<input id="q" placeholder="🔍 Rechercher" value="${esc(search)}">`;
function vCaisse(){return searchBox()+(D.held.length?`<div class="chips">${D.held.map(h=>btn('resume',h.id,`${h.num?'🧾 '+N(h.num)+' non payé ·':'⏳'} ${esc(h.data.table)} · ${F(somme(h.data.lines))}`)).join('')}</div>`:'')+catBar()+
 `<div class="grid">${filtered().filter(x=>!x.off).map(x=>`<button class="it" data-a="add" data-v="${esc(x.id)}"><span>${esc(x.nom)}</span><b>${x.v.length>1?x.v.map(v=>Q(v.p)).join(' / ')+' F':x.v[0].p?F(x.v[0].p):'Prix à saisir'}</b></button>`).join('')||'<p>Aucun article.</p>'}</div>`}
const saleRow=s=>`<div class="row"><div>${N(s.num)} · ${H(s.t)} ${esc(s.tbl||'')}<div class="${s.annule?'bad':'mu'}">${s.annule?'ANNULÉE':esc(s.pay)} · ${esc(s.par)}</div></div><strong>${F(s.total)}</strong>${btn('sale',s.id,'Ticket')}</div>`;
function vArret(){const v=D.mine.filter(s=>!s.annule),dep=D.dep.filter(d=>!d.annule);
 return `<div class="kpi"><div>Mes ventes<b>${F(v.reduce((a,s)=>a+ +s.total,0))}</b></div><div>Tickets<b>${v.length}</b></div><div>Espèces<b>${F(v.filter(s=>s.pay==='Espèces').reduce((a,s)=>a+ +s.total,0))}</b></div><div>Dépenses<b>${F(dep.reduce((a,d)=>a+ +d.montant,0))}</b></div></div>
 <h2>Nouvelle dépense payée par la caisse</h2><input id="dl" placeholder="Libellé (glace, gaz…)"><label>Montant (F)</label><input id="dm" type="number" inputmode="numeric"><div class="act">${btn('expense','','Enregistrer la dépense')}</div>
 ${dep.map(d=>`<div class="row"><div>${esc(d.libelle)}</div><strong>${F(d.montant)}</strong></div>`).join('')}
 <div class="act">${btn('closeform','','🔒 Arrêt de caisse',1)}</div>
 <h2>Ventes en cours</h2>${D.mine.map(saleRow).join('')||'<p class="mu">Aucune vente.</p>'}
 <h2>Mes arrêts de caisse</h2>${D.clos.map(c=>`<div class="row"><div>${H(c.t)}<div class="mu">Écart ${F(c.data.ecart)}</div></div>${btn('closure',c.id,'Ticket')}</div>`).join('')}`}
const stockList=fn=>rayons()+D.stock.filter(s=>s.grp===rayon).map(fn).join('');
const low=()=>D.stock.filter(s=>s.compte&&+s.q<=+s.seuil);
function vStock(){const l=low();return `${l.length?`<div class="note bad">⚠️ Stock bas (${l.length}) : ${l.map(s=>esc(s.nom)+' ('+Q(s.q)+')').join(', ')}</div>`:''}<div class="act">${btn('newstock','','+ Nouvel article',1)}</div>
 ${stockList(s=>`<div class="row"><div><strong>${esc(s.nom)}</strong><div class="${s.compte&&+s.q<=+s.seuil?'bad':'mu'}">${s.compte?Q(s.q)+' '+esc(s.unit)+' · alerte à '+Q(s.seuil):'Pas encore compté'}</div></div>${btn('stk',s.id,'Gérer')}</div>`)}
 <h2>Historique</h2>${D.moves.map(m=>`<div class="row"><div>${esc(m.nom)}<div class="mu">${H(m.t)} · ${({in:'Réception',out:'Sortie',set:'Inventaire'})[m.op]} · ${esc(m.par)}${+m.cout?' · '+F(m.cout):''}</div></div><span class="${+m.d<0?'bad':''}">${+m.d>0?'+':''}${Q(m.d)} → ${Q(m.q)}</span></div>`).join('')}`}
const counts={};
function vInv(){return `<div class="note">Saisissez les quantités comptées, puis validez. Les écarts sont enregistrés dans l’historique.</div>${stockList(s=>`<div class="row"><div>${esc(s.nom)}<div class="mu">Théorique : ${Q(s.q)} ${esc(s.unit)}</div></div><input class="ct" data-i="${esc(s.id)}" type="number" step="any" min="0" inputmode="decimal" value="${esc(counts[s.id]??'')}"></div>`)}<div class="act">${btn('saveinv','','✅ Valider l’inventaire',1)}</div>`}
function recap(){const v=D.sales.filter(s=>!s.annule);return{v,ca:v.reduce((a,s)=>a+ +s.total,0),dep:D.exp.filter(d=>!d.annule).reduce((a,d)=>a+ +d.montant,0),ach:D.achats.reduce((a,m)=>a+ +m.cout,0)}}
function vAdmin(){const r=recap(),att=D.users.filter(u=>u.role==='aucun').length;return `${att?`<div class="note">👤 ${att} compte(s) en attente : voir Utilisateurs en bas de page.</div>`:''}<label>Soirée du</label><input id="date" type="date" value="${date}">
 <div class="kpi" style="margin-top:8px"><div>Recettes<b>${F(r.ca)}</b></div><div>Ventes<b>${r.v.length}</b></div><div>Dépenses caisse<b>${F(r.dep)}</b></div><div>Achats stock<b>${F(r.ach)}</b></div><div>Solde<b>${F(r.ca-r.dep-r.ach)}</b></div><div>Stocks bas<b>${low().length}</b></div></div>
 <div class="act">${btn('nightrecap','','🖨️ Ticket récap de la soirée',1)}${btn('csv','','⬇️ CSV')}</div>
 <h2>Tickets non payés</h2>${enAttente().map(h=>`<div class="row"><div>${N(h.num)} · ${esc(h.data.table)}<div class="mu">${H(h.data.t)} · ${esc(h.data.par)} · ${F(somme(h.data.lines))}</div></div>${btn('reprint',h.id,'Ticket')}${btn('askbill',h.id,'Annuler')}</div>`).join('')||'<p class="mu">Aucun.</p>'}
 <h2>Arrêts de caisse</h2>${D.closday.map(c=>`<div class="row"><div>${esc(c.par)} · ${H(c.t)}<div class="${+c.data.ecart<0?'bad':'mu'}">Écart ${F(c.data.ecart)}</div></div>${btn('closure',c.id,'Ticket')}</div>`).join('')||'<p class="mu">Aucun.</p>'}
 <h2>Dépenses</h2>${D.exp.map(d=>`<div class="row"><div>${esc(d.libelle)}<div class="mu">${esc(d.par)}${d.annule?' · ANNULÉE':''}</div></div><strong>${F(d.montant)}</strong>${d.annule?'':btn('askdep',d.id,'Annuler')}</div>`).join('')||'<p class="mu">Aucune.</p>'}
 <h2>Ventes</h2>${D.sales.map(saleRow).join('')||'<p class="mu">Aucune.</p>'}
 <h2>Utilisateurs</h2>${D.users.map(u=>`<div class="row"><div>${esc(u.nom)}<div class="mu">${esc(u.email)} · ${esc(u.role)}</div></div>${u.id===me.id?'':btn('user',u.id,'Accès')}</div>`).join('')}
 <h2>Logo</h2><input id="lf" type="file" accept="image/*">`}
function vMenu(){return searchBox()+`<div class="act">${btn('edit','','+ Nouvel article',1)}</div>`+catBar()+filtered().map(x=>`<div class="row"><div>${esc(x.nom)}<div class="mu">${esc(x.cat)} · ${x.v.map(v=>(v.n?esc(v.n)+' : ':'')+F(v.p)).join(' | ')}${x.off?' · indisponible':''}</div></div>${btn('edit',x.id,'Modifier')}</div>`).join('')}

/* ---------- commande ---------- */
function step(){const{x,i,c}=pick,v=x.v[i];
 if(x.choix&&c===undefined)return open_(`<h2>${esc(x.choix.t)}</h2>${x.choix.o.map(id=>`<div class="act">${btn('choice',id,esc(drinkName(id)))}</div>`).join('')}<div class="act">${btn('close','','Annuler')}</div>`);
 if(!v.p&&!pick.prix)return open_(`<h2>${esc(x.nom)}</h2><label>Prix de vente (F)</label><input id="pv" type="number" inputmode="numeric"><div class="act">${btn('close','','Annuler')}${btn('price','','Ajouter',1)}</div>`);
 const l={item:x.id,v:i,choix:c,prix:pick.prix,n:1,p:v.p||pick.prix,r:x.r,nom:x.nom+(v.n?' ('+v.n+')':'')+(c?' + '+drinkName(c):'')};
 const same=cart.find(o=>o.nom===l.nom&&o.p===l.p);if(same)same.n++;else cart.push(l);saleId=null;close_();render()}
// les vendeurs n'ont pas accès au stock : le nom de la boisson vient de la carte
const drinkName=id=>items().find(x=>x.v.length===1&&x.v[0].c&&Object.keys(x.v[0].c).length===1&&x.v[0].c[id]===1)?.nom||id;
const byRay=(lines,fn)=>['Cuisine','Boissons'].map(k=>{const h=lines.map((l,i)=>(l.r||'Cuisine')===k?fn(l,i):'').join('');return h?`<h2>${k}</h2>${h}`:''}).join('');
function showCart(){if(!cart.length){close_();return render()}
 open_(`<h2>Commande ${N(heldNum)}</h2>${heldNum?'<div class="note">Ticket déjà imprimé, en attente de paiement. Seul l’administrateur peut retirer un article.</div>':''}${byRay(cart,(l,i)=>`<div class="row"><div>${esc(l.nom)}<div class="mu">${F(l.p*l.n)}</div></div>${btn('less',i,'−')}<b>${l.n}</b>${btn('more',i,'+')}</div>`)}
 <h2>Total : ${F(total())}</h2><label>Table / client</label><input id="tb" value="${esc(table)}" placeholder="Table 4"><label>Paiement</label><select id="pay">${[...PAYS,...(is('admin')?['Offert']:[])].map(p=>`<option>${p}</option>`).join('')}</select>
 <label>Montant reçu (espèces, facultatif)</label><input id="rc" type="number" inputmode="numeric">
 <div class="act">${btn('bill','','🖨️ Ticket à payer plus tard')}</div><div class="act">${btn('hold','','⏳ En attente')}${btn('clear','',heldNum?'Retirer de l’écran':'Vider')}${btn('close','','Fermer')}</div><div class="act">${btn('pay','','✅ Encaisser',1)}</div>`)}

/* ---------- tickets ---------- */
const L=(a,b)=>`<div class="l"><span>${a}</span><span>${b}</span></div>`;
const head=t=>`<div class="c"><img src="${ticketLogo()}" alt=""><br><b>KETTLEHOUSE</b><br>Ouaga 2000 - vers Salitas<br>+226 77 34 33 88<br><b>${t}</b></div><hr>`;
let tk='';
function ticket(body,extra=''){tk=`<div class="tk">${body}</div>`;open_(tk+`<div class="act">${extra}${btn('close','','Fermer')}${btn('print','','🖨️ Imprimer',1)}</div>`)}
function billTicket(h){const d=h.data;ticket(head('ADDITION À PAYER')+L(H(d.t),esc(d.table))+L(N(h.num),esc(d.par))+'<hr>'+d.lines.map(l=>L(l.n+' x '+esc(l.nom),F(l.n*l.p))).join('')+'<hr><b>'+L('TOTAL À PAYER',F(somme(d.lines)))+'</b><div class="c"><b>*** NON PAYÉ ***</b></div>',btn('resume',h.id,'✅ Encaisser'))}
function saleTicket(s,recu){ticket(head('TICKET DE CAISSE')+L(H(s.t),esc(s.tbl||''))+L(N(s.num),esc(s.par))+'<hr>'+s.lines.map(l=>L(l.n+' x '+esc(l.nom),F(l.n*l.p))).join('')+'<hr><b>'+L('TOTAL',F(s.total))+'</b>'+L('Paiement',esc(s.pay))+(recu>0?L('Reçu',F(recu))+L('Monnaie',F(recu-s.total)):'')+(s.annule?'<div class="c"><b>*** ANNULÉE ***</b></div>':'')+'<hr><div class="c">Merci et à bientôt !</div>',is('admin')&&!s.annule?btn('askcancel',s.id,'Annuler la vente'):'')}
function summary(ventes){const v=ventes.filter(s=>!s.annule),pay={},art={},ray={};v.forEach(s=>{pay[s.pay]=(pay[s.pay]||0)+ +s.total;if(s.pay!=='Offert')s.lines.forEach(l=>ray[l.r]=(ray[l.r]||0)+l.n*l.p);s.lines.forEach(l=>{const a=art[l.nom]||(art[l.nom]={n:0,m:0,r:l.r});a.n+=l.n;a.m+=l.n*l.p})});
 const ca=v.reduce((a,s)=>a+ +s.total,0);return{ca,html:L('Nombre de tickets',v.length)+L('Annulés',ventes.length-v.length)+'<b>'+L('TOTAL VENTES',F(ca))+'</b><hr>'+Object.entries(pay).map(([k,m])=>L(esc(k),F(m))).join('')+'<hr>'+Object.entries(ray).map(([k,m])=>L(esc(k),F(m))).join('')+['Cuisine','Boissons'].map(k=>{const r=Object.entries(art).filter(([,a])=>a.r===k);return r.length?`<hr><b>${k.toUpperCase()}</b>`+r.map(([n,a])=>L(a.n+' x '+esc(n),F(a.m))).join(''):''}).join('')}}
const impayes=l=>'<hr><b>TICKETS NON PAYÉS</b>'+(l.map(x=>L(N(x.num)+' '+esc(x.table),F(x.total))).join('')||'<div>Aucun</div>');
const enAttente=()=>D.held.filter(h=>h.num).sort((a,b)=>a.num-b.num);
const depenses=(d)=>'<hr><b>DÉPENSES</b>'+(d.map(x=>L(esc(x.libelle),F(x.montant))).join('')||'<div>Aucune</div>')+'<b>'+L('TOTAL DÉPENSES',F(d.reduce((a,x)=>a+ +x.montant,0)))+'</b>';
function closureTicket(c){const d=c.data;ticket(head('ARRÊT DE CAISSE N° '+c.id)+L(H(c.t),esc(c.par))+'<hr>'+summary(d.ventes).html+depenses(d.depenses)+impayes(d.impayes||[])+'<hr>'+L('Fond de caisse',F(d.fond))+L('Espèces attendues',F(d.attendu))+L('Espèces comptées',F(d.compte))+'<b>'+L('ÉCART',F(d.ecart))+'</b><br><br>Signature vendeur :<br><br>Signature responsable :<br><br>')}
function nightTicket(){const s=summary(D.sales),r=recap(),d=D.exp.filter(x=>!x.annule);ticket(head('RÉCAP SOIRÉE '+date.split('-').reverse().join('/'))+s.html+depenses(d)+impayes(enAttente().map(h=>({num:h.num,table:h.data.table,total:somme(h.data.lines)})))+'<hr><b>ACHATS DE STOCK</b>'+(D.achats.map(m=>L(esc(m.nom),F(m.cout))).join('')||'<div>Aucun</div>')+'<hr>'+L('Recettes',F(r.ca))+L('- Dépenses caisse',F(r.dep))+L('- Achats stock',F(r.ach))+'<b>'+L('SOLDE',F(r.ca-r.dep-r.ach))+'</b><hr>'+(D.closday.map(c=>L('Écart '+esc(c.par),F(c.data.ecart))).join('')||'<div>Aucun arrêt de caisse</div>'))}

/* ---------- formulaires ---------- */
function editForm(){open_(`<h2>${ed.id?'Modifier':'Nouvel article'}</h2><label>Nom</label><input id="en" value="${esc(ed.nom)}"><label>Rayon</label><select id="er"><option>Cuisine</option><option ${ed.r==='Boissons'?'selected':''}>Boissons</option></select><label>Catégorie</label><input id="ec" value="${esc(ed.cat)}">
 ${ed.v.map((v,i)=>`<label>Format (facultatif)</label><input class="vn" value="${esc(v.n)}"><label>Prix (F)</label><input class="vp" type="number" value="${v.p}">
 <label>Stock consommé à chaque vente</label>${Object.entries(v.c||{}).map(([k,n])=>`<div class="row"><div>${esc(D.stock.find(s=>s.id===k)?.nom||k)} × ${Q(n)}</div>${btn('rmc',i+'|'+k,'Retirer')}</div>`).join('')}
 <select class="cs" data-i="${i}"><option value="">+ Lier un article…</option>${D.stock.map(s=>`<option value="${esc(s.id)}">${esc(s.nom)} (${esc(s.unit)})</option>`).join('')}</select><input class="cq" data-i="${i}" type="number" step="any" value="1">${btn('addc',i,'Ajouter ce lien')}`).join('<hr>')}
 <label>Disponibilité</label><select id="eo"><option value="">Disponible</option><option value="1" ${ed.off?'selected':''}>Indisponible</option></select><div class="act">${btn('close','','Annuler')}${btn('saveitem','','Enregistrer',1)}</div>`)}
function readEd(){ed.nom=$('#en').value.trim();ed.r=$('#er').value;ed.cat=$('#ec').value.trim()||'Divers';ed.off=!!$('#eo').value;const n=dlg.querySelectorAll('.vn'),p=dlg.querySelectorAll('.vp');ed.v.forEach((v,i)=>{v.n=n[i].value.trim();v.p=Math.max(0,+p[i].value||0)})}
function loadLogo(f){const r=new FileReader();r.onload=()=>{const i=new Image();i.onload=()=>{const k=Math.min(1,256/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=i.width*k;c.height=i.height*k;c.getContext('2d').drawImage(i,0,0,c.width,c.height);run(async()=>{ok_(await sb.from('config').upsert({id:'main',data:{logo:c.toDataURL('image/png')}}));await refresh();say('Logo enregistré.')})};i.src=r.result};r.readAsDataURL(f)}

/* ---------- actions ---------- */
const rpc=async(f,a)=>ok_(await sb.rpc(f,a));
const A={
 eye:()=>{const i=$('#pw'),v=i.type==='password',b=document.querySelector('[data-a=eye]');i.type=v?'text':'password';b.textContent=v?'🙈 Masquer':'👁 Afficher';b.setAttribute('aria-pressed',v)},
 install:async()=>{if(invite){invite.prompt();await invite.userChoice;invite=null;return}say(/iPhone|iPad/.test(navigator.userAgent)?'Sur iPhone : ouvrez cette page dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».':'Ouvrez le menu ⋮ du navigateur, puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».')},
 close:close_,print:()=>{$('#print').innerHTML=tk;window.print()},
 signin:()=>run(async()=>{const r=await sb.auth.signInWithPassword({email:$('#em').value.trim(),password:$('#pw').value});if(r.error)return say('E-mail ou mot de passe incorrect.');await enter(r.data.user)}),
 reload:()=>location.reload(),mode:v=>{signup=v==='new';login()},
 signup:()=>{const nom=$('#nm').value.trim(),email=$('#em').value.trim(),password=$('#pw').value;if(!nom||!email||password.length<8)return say('Saisissez votre nom, votre e-mail et un mot de passe d’au moins 8 caractères.');run(async()=>{const r=await sb.auth.signUp({email,password,options:{data:{nom}}});if(r.error)return say(/not allowed|disabled/i.test(r.error.message)?'Les inscriptions sont fermées. Contactez l’administrateur.':/registered/i.test(r.error.message)?'Cette adresse a déjà un compte.':r.error.message);signup=false;if(r.data.session)await enter(r.data.user);else{login();say('Compte créé. Confirmez votre adresse depuis l’e-mail reçu, puis connectez-vous.')}})},
 logout:async()=>{await sb.auth.signOut();location.reload()},
 tab:v=>{tab=v;search='';cat='Tout';render();run(refresh)},rayon:v=>{rayon=v;cat='Tout';search='';render()},cat:v=>{cat=v;render()},cart:showCart,
 add:v=>{const x=items().find(m=>m.id===v);pick={x,i:0};if(x.v.length>1)open_(`<h2>${esc(x.nom)}</h2>${x.v.map((o,i)=>`<div class="act">${btn('variant',i,esc(o.n)+' · '+F(o.p))}</div>`).join('')}<div class="act">${btn('close','','Annuler')}</div>`);else step()},
 variant:v=>{pick.i=+v;step()},choice:v=>{pick.c=v;step()},price:()=>{const p=+$('#pv').value;if(p>0){pick.prix=p;step()}},
 more:v=>{table=$('#tb').value;cart[v].n++;saleId=null;showCart();render()},less:v=>{table=$('#tb').value;if(--cart[v].n<1)cart.splice(v,1);saleId=null;showCart();render()},
 clear:()=>{cart=[];table='';heldId=heldNum=saleId=null;close_();render()},
 hold:()=>{table=$('#tb').value.trim()||'Client';run(async()=>{if(heldNum)await rpc('emettre',{p_id:heldId,p_table:table,p_lines:cart});else ok_(await sb.from('held').upsert({id:heldId||crypto.randomUUID(),data:{table,lines:cart}}));cart=[];table='';heldId=heldNum=null;close_();await refresh()})},
 bill:()=>{table=$('#tb').value.trim()||'Client';run(async()=>{heldId=heldId||crypto.randomUUID();let h=await rpc('emettre',{p_id:heldId,p_table:table,p_lines:cart});h=Array.isArray(h)?h[0]:h;cart=[];table='';heldId=heldNum=saleId=null;billTicket(h);await refresh()})},
 resume:v=>{if(cart.length&&heldId!==v)return say('Encaissez ou mettez d’abord la commande actuelle en attente.');const h=D.held.find(x=>x.id===v);cart=structuredClone(h.data.lines);table=h.data.table;heldId=v;heldNum=h.num;saleId=null;render();showCart()},
 pay:()=>{table=$('#tb').value.trim();const pay=$('#pay').value,recu=+$('#rc').value;run(async()=>{saleId=saleId||crypto.randomUUID();let s=await rpc('encaisser',{p_id:saleId,p_lines:cart.map(({item,v,choix,prix,n})=>({item,v,choix,prix,n})),p_table:table,p_pay:pay,p_held:heldId});s=Array.isArray(s)?s[0]:s;cart=[];table='';heldId=heldNum=saleId=null;saleTicket(s,pay==='Espèces'?recu:0);await refresh()})},
 askbill:v=>open_(`<p>Annuler ce ticket non payé ?</p><div class="act">${btn('close','','Non')}${btn('delbill',v,'Oui, annuler',1)}</div>`),
 delbill:v=>run(async()=>{await rpc('annuler_addition',{p_id:v});close_();await refresh()}),
 reprint:v=>billTicket(D.held.find(x=>x.id===v)),
 sale:v=>saleTicket([...(D.sales||[]),...D.mine].find(s=>s.id===v)),
 askcancel:v=>open_(`<p>Annuler cette vente et remettre les articles en stock ?</p><div class="act">${btn('close','','Non')}${btn('cancel',v,'Oui, annuler',1)}</div>`),
 cancel:v=>run(async()=>{await rpc('annuler_vente',{p_id:v});close_();await refresh()}),
 expense:()=>{const l=$('#dl').value.trim(),m=+$('#dm').value;if(!l||!(m>0))return say('Saisissez un libellé et un montant.');run(async()=>{await rpc('depense',{p_libelle:l,p_montant:m});await refresh();say('Dépense enregistrée.')})},
 askdep:v=>open_(`<p>Annuler cette dépense ?</p><div class="act">${btn('close','','Non')}${btn('deldep',v,'Oui',1)}</div>`),
 deldep:v=>run(async()=>{await rpc('annuler_depense',{p_id:+v});close_();await refresh()}),
 closeform:()=>{if(D.held.length)warn('Attention : des commandes sont encore en attente.');open_(`<h2>Arrêt de caisse</h2><p class="mu">Comptez l’argent avant de valider. L’opération est définitive.</p><label>Fond de caisse au départ (F)</label><input id="fo" type="number" inputmode="numeric" value="0"><label>Espèces comptées (F)</label><input id="co" type="number" inputmode="numeric"><div class="act">${btn('close','','Annuler')}${btn('doclose','','Valider',1)}</div>`)},
 doclose:()=>{if($('#co').value==='')return;const f=+$('#fo').value,c=+$('#co').value;run(async()=>{let r=await rpc('cloturer',{p_fond:f,p_compte:c});r=Array.isArray(r)?r[0]:r;closureTicket(r);await refresh()})},
 closure:v=>closureTicket([...(D.closday||[]),...D.clos].find(c=>String(c.id)===v)),
 nightrecap:nightTicket,
 stk:v=>{const s=D.stock.find(x=>x.id===v);open_(`<h2>${esc(s.nom)}</h2><p>En stock : <b>${Q(s.q)} ${esc(s.unit)}</b></p><label>Opération</label><select id="op"><option value="in">Réception (ajouter)</option><option value="out">Perte / sortie</option></select><label>Quantité</label><input id="qt" type="number" step="any" min="0"><label>Coût d’achat total (F)</label><input id="co" type="number"><label>Seuil d’alerte</label><input id="se" type="number" step="any" value="${+s.seuil}"><div class="act">${btn('close','','Annuler')}${btn('savestk',v,'Enregistrer',1)}</div>`)},
 savestk:v=>{const q=$('#qt').value,o={p_id:v,p_op:$('#op').value,p_q:q===''?null:+q,p_cout:+$('#co').value||0,p_seuil:+$('#se').value||0};run(async()=>{await rpc('mouvement',o);close_();await refresh()})},
 saveinv:()=>run(async()=>{const e=Object.entries(counts).filter(([,v])=>v!=='');for(const[id,v]of e){await rpc('mouvement',{p_id:id,p_op:'set',p_q:+v});delete counts[id]}await refresh();say(e.length+' article(s) inventorié(s).')}),
 newstock:()=>open_(`<h2>Nouvel article</h2><label>Nom</label><input id="nn"><label>Unité</label><select id="nu"><option>pièce</option><option>kg</option><option>litre</option><option>bouteille</option><option>portion</option><option>casier</option></select><label>Rayon</label><select id="ng"><option>Cuisine</option><option>Boissons</option></select><div class="act">${btn('close','','Annuler')}${btn('savenew','','Créer',1)}</div>`),
 savenew:()=>{const nom=$('#nn').value.trim();if(!nom)return;const o={id:crypto.randomUUID(),nom,unit:$('#nu').value,grp:$('#ng').value};run(async()=>{ok_(await sb.from('stock').insert(o));rayon=o.grp;close_();await refresh()})},
 user:v=>{const u=D.users.find(x=>x.id===v);open_(`<h2>${esc(u.email)}</h2><label>Nom affiché</label><input id="un" value="${esc(u.nom)}"><label>Accès</label><select id="ur">${[['aucun','Bloqué'],['vendeur','Vendeur'],['manager','Manager'],['admin','Administrateur']].map(([k,t])=>`<option value="${k}" ${u.role===k?'selected':''}>${t}</option>`).join('')}</select><div class="act">${btn('close','','Annuler')}${btn('saveuser',v,'Enregistrer',1)}</div>`)},
 saveuser:v=>{const o={nom:$('#un').value.trim(),role:$('#ur').value};run(async()=>{ok_(await sb.from('profiles').update(o).eq('id',v));close_();await refresh()})},
 edit:v=>{const x=items().find(m=>m.id===v);ed=x?structuredClone(x):{id:'',nom:'',cat:cat==='Tout'?'Divers':cat,r:rayon,v:[{n:'',p:0,c:{}}]};editForm()},
 addc:i=>{const k=dlg.querySelector(`.cs[data-i="${i}"]`).value,n=+dlg.querySelector(`.cq[data-i="${i}"]`).value;if(k&&n>0){readEd();(ed.v[i].c||(ed.v[i].c={}))[k]=n;editForm()}},
 rmc:v=>{const[i,k]=v.split('|');readEd();delete ed.v[i].c[k];editForm()},
 saveitem:()=>{readEd();if(!ed.nom)return;const{id,...data}=ed;run(async()=>{ok_(await sb.from('menu').upsert({id:id||crypto.randomUUID(),data}));close_();await refresh()})},
 csv:()=>{const q=s=>'"'+String(s??'').replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')+'"';const rows=[['Ticket','Date','Vendeur','Table','Paiement','Article','Quantité','Prix','Montant','Annulée']];D.sales.forEach(s=>s.lines.forEach(l=>rows.push([N(s.num),H(s.t),s.par,s.tbl,s.pay,l.nom,l.n,l.p,s.pay==='Offert'?0:l.n*l.p,s.annule?'oui':''])));const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(q).join(';')).join('\n')]));a.download='ventes-'+date+'.csv';a.click()}
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b&&sb)A[b.dataset.a](b.dataset.v)});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='q'){search=t.value;render()}if(t.classList.contains('ct'))counts[t.dataset.i]=t.value});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='date'&&t.value){date=t.value;run(refresh)}if(t.id==='lf'&&t.files[0])loadLogo(t.files[0])});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='pw')A[signup?'signup':'signin']()});
start();
