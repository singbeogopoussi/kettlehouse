const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const F=n=>Math.round(+n||0).toLocaleString('fr-FR')+' F',Q=n=>(Math.round(n*100)/100).toLocaleString('fr-FR');
const jour=(t=Date.now())=>new Date(t-4*36e5).toISOString().slice(0,10);
const H=t=>new Date(t).toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Africa/Ouagadougou'});
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const N=n=>n?'N° '+String(n).padStart(6,'0'):'';
const somme=l=>l.reduce((a,x)=>a+x.p*x.n,0);
const PAYS=['Espèces','Orange Money','Moov Money','Carte bancaire'];
let sb,me=null,D={},tab='',rayon='Cuisine',cat='Tout',search='',date=jour(),period=1,cart=[],table='',cmd=null,lot=null,pick=null,ed=null,busy=false,signup=false;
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
const ROLES={aucun:'Bloqué',proprietaire:'Propriétaire',admin:'Administrateur général',gestionnaire:'Gestionnaire',caissier:'Caissier',serveur:'Serveur',barman:'Barman',cuisinier:'Cuisinier',magasinier:'Magasinier'};
const CATS=['Salaires','Factures (eau, électricité, gaz)','Loyer et charges','Entretien','Transport','Achat de marchandises','Autre'];
const DIR=['proprietaire','gestionnaire','admin'],GERE=['gestionnaire','admin'];
const TABS=[['dash','📊 Tableau',['proprietaire','admin']],['valid','✅ Validations',DIR],['vente','🧾 Commandes',['caissier','serveur','barman',...GERE]],['prep','👨‍🍳 Préparation',['cuisinier','barman',...GERE]],['caisse','💰 Caisse',['caissier',...GERE]],['ventes','🧮 Ventes',DIR],['stock','📦 Stock',['magasinier',...DIR]],['mystock','📦 Mon stock',['caissier','barman','cuisinier']],['dep','💸 Dépenses',DIR],['menu','🍽️ Menu et fiches',DIR],['equipe','👥 Équipe',DIR],['journal','🗂️ Journal',DIR]];
const tabs=()=>TABS.filter(t=>t[2].includes(me.role));
async function enter(user){
 me=ok_(await sb.from('profiles').select('*').eq('id',user.id))[0];
 $('#out').hidden=false;
 if(!me||me.role==='aucun'){$('#view').innerHTML=`<p>Compte créé, en attente de validation. Le gestionnaire doit vous attribuer un accès.</p><div class="act">${btn('reload','','🔄 Vérifier à nouveau',1)}</div>`;me=null;return}
 $('#who').textContent=me.nom+' · '+ROLES[me.role];$('#clock').hidden=false;
 tab=me.role==='gestionnaire'?'vente':tabs()[0][0];await load();render();
}
async function get(t,f){let q=sb.from(t).select('*');if(f)q=f(q);return ok_(await q)}
async function all(t,f){let out=[];for(let i=0;;i+=1000){const p=await get(t,q=>(f?f(q):q).range(i,i+999));out=out.concat(p);if(p.length<1000)return out}}
const rpc=async(f,a)=>ok_(await sb.rpc(f,a));
const un=r=>Array.isArray(r)?r[0]:r;
const depuis=()=>jour(new Date(date+'T12:00Z').getTime()-(period-1)*864e5+4*36e5);
async function load(){
 const W={config:get('config'),menu:all('menu',q=>q.order('id'))},id=me.id,in_=q=>q.gte('jour',depuis()).lte('jour',date);
 const is_=(...r)=>r.includes(me.role);
 if(is_('caissier','serveur','barman',...GERE))W.open=all('commandes',q=>q.eq('statut','ouverte').order('num'));
 if(is_('cuisinier','barman',...GERE))W.prep=rpc('preparation');
 if(is_('caissier',...GERE)){W.mine=all('commandes',q=>q.eq('statut','payee').is('closure_id',null).order('num',{ascending:false}));W.etat=rpc('etat_caisse');W.clos=get('closures',q=>q.eq('uid',id).order('id',{ascending:false}).limit(10))}
 if(is_('serveur','barman'))W.mine=all('commandes',q=>q.eq('uid',id).eq('jour',jour()).eq('statut','payee').order('num',{ascending:false}));
 if(is_('proprietaire'))W.etat=rpc('etat_caisse');
 if(is_('caissier','barman','cuisinier'))W.dispo=rpc('dispo');
 if(is_('barman','cuisinier'))W.decl=get('declarations',q=>q.eq('uid',id).order('id',{ascending:false}).limit(20));
 if(is_('magasinier',...DIR)){W.stock=all('stock',q=>q.order('nom'));W.moves=get('moves',q=>q.order('id',{ascending:false}).limit(100));W.decl=get('declarations',q=>q.order('id',{ascending:false}).limit(50))}
 if(is_(...DIR)){
  W.sales=all('commandes',q=>q.eq('statut','payee').gte('paye_jour',depuis()).lte('paye_jour',date).order('num',{ascending:false}));
  W.annul=all('commandes',q=>in_(q.eq('statut','annulee')));W.exp=all('expenses',q=>in_(q).order('id',{ascending:false}));W.mv=all('moves',in_);
  W.closday=get('closures',q=>in_(q).order('id',{ascending:false}));W.users=get('profiles',q=>q.order('nom'));W.pres=all('presences',q=>in_(q).order('id',{ascending:false}));
  W.val=get('validations',q=>q.order('id',{ascending:false}).limit(60));W.audit=get('audit',q=>q.order('id',{ascending:false}).limit(80))}
 if(!D.photos)W.photos=get('photos').then(l=>Object.fromEntries(l.map(p=>[p.id,p.img]))).catch(()=>null);
 const k=Object.keys(W),v=await Promise.all(Object.values(W));k.forEach((n,i)=>D[n]=v[i]);logo();
}
async function refresh(){await load();render()}
setInterval(()=>{const a=document.activeElement;if(me&&!busy&&!dlg.open&&!(a&&/INPUT|SELECT|TEXTAREA/.test(a.tagName))&&!['stock','dep'].includes(tab))refresh().then(()=>warn('')).catch(()=>warn('Connexion perdue : les données affichées peuvent être anciennes.'))},15000);

const items=()=>D.menu.map(r=>({id:r.id,...r.data})).filter(x=>x.v).sort((a,b)=>(a.o??1e9)-(b.o??1e9));
const total=()=>cart.reduce((a,l)=>a+l.p*l.n,0),sum=(l,f)=>l.reduce((a,x)=>a+ +f(x),0);
const row=(t,sub,right='',cls='mu')=>`<div class="row"><div>${t}<div class="${cls}">${sub}</div></div>${right}</div>`;
const vide=t=>`<p class="mu">${t||'Aucun.'}</p>`;
const can=(...r)=>r.includes(me.role);
function render(){
 if(!me)return;
 const att=can('proprietaire')?D.val.filter(v=>v.statut==='attente').length:0;
 $('#nav').innerHTML=tabs().map(([k,t])=>`<button class="${tab===k?'on':''}" data-a="tab" data-v="${k}">${t}${k==='valid'&&att?' ('+att+')':''}</button>`).join('');
 const n=cart.reduce((a,l)=>a+l.n,0);$('#bar').hidden=!(tab==='vente'&&n);document.body.classList.toggle('vente',tab==='vente');$('#bar').textContent=`Voir la saisie (${n}) · ${F(total())}`;
 const a=document.activeElement,foc=a&&a.id==='q',x=$('#nav').scrollLeft,cx=$('.cats')?.scrollLeft||0;
 $('#view').innerHTML=V[tab]();if($('.cats'))$('.cats').scrollLeft=cx;
 if(foc){const q=$('#q');q.focus();q.setSelectionRange(q.value.length,q.value.length)}
}
const filtered=()=>items().filter(x=>(search?true:x.r===rayon&&(cat==='Tout'||x.cat===cat))&&norm(x.nom).includes(norm(search)));
const catBar=()=>(can('barman')?'':rayons())+chips(['Tout',...new Set(items().filter(x=>x.r===rayon).map(x=>x.cat))],cat,'cat');
const searchBox=()=>`<input id="q" placeholder="🔍 Rechercher" value="${esc(search)}">`;
const periodBar=()=>`<div class="act">${[[1,'Jour'],[7,'7 jours'],[30,'30 jours']].map(([v,t])=>btn('period',v,t,period===v)).join('')}</div><label>Jusqu’au</label><input id="date" type="date" value="${date}">`;
const cout=x=>x.v.map(v=>Object.entries(v.c||{}).reduce((a,[k,n])=>a+n*(D.stock?.find(s=>s.id===k)?.cu||0),0));
const stats=()=>{const v=D.sales,ca=sum(v,s=>s.total),cogs=sum(v,s=>s.cout),dep=D.exp.filter(e=>!e.annule),dt=sum(dep,e=>e.montant),charges=sum(dep.filter(e=>e.cat!=='Achat de marchandises'),e=>e.montant),ach=sum(D.mv,m=>m.cout),
 pertes=-sum(D.mv.filter(m=>m.op==='out'),m=>m.valeur),ecarts=sum(D.mv.filter(m=>m.op==='set'),m=>m.valeur),pay={},top={},emp={},srv={};
 v.forEach(s=>{parts(s).forEach(p=>pay[p.m]=(pay[p.m]||0)+ +p.v);emp[s.caissier]=(emp[s.caissier]||0)+ +s.total;const q=srv[s.par]||(srv[s.par]={n:0,m:0});q.n++;q.m+=+s.total;s.lines.forEach(l=>{const t=top[l.nom]||(top[l.nom]={n:0,m:0});t.n+=l.n;t.m+=l.n*l.p})});
 return{v,ca,cogs,dt,charges,ach,pertes,ecarts,pay,top,emp,srv,marge:ca-cogs,benef:ca-cogs-charges-pertes,val:sum(D.stock.filter(s=>+s.q>0),s=>s.q*s.cu),low:D.stock.filter(s=>s.compte&&+s.q<=+s.seuil),sansCout:D.stock.filter(s=>s.compte&&!+s.cu).length}};
const saleRow=s=>row(`${N(s.num)} · ${esc(s.tbl||'')}`,`${H(s.paye_t||s.t)} · ${s.statut==='annulee'?'ANNULÉ : '+esc(s.motif):esc(s.pay||'non payé')} · ${esc(s.par)}`,`<strong>${F(s.total)}</strong>${btn('ticket',s.id,'Ticket')}`,s.statut==='annulee'?'bad':'mu');
const stockRows=(l,action)=>l.filter(s=>(s.grp==='Cuisine'?'Cuisine':'Boissons')===rayon).map(s=>row(`<strong>${esc(s.nom)}</strong>`,s.compte?`${Q(s.q)} ${esc(s.unit)} · alerte à ${Q(s.seuil)}${action==='stk'&&+s.cu?' · coût '+F(s.cu):''}`:'Pas encore compté',action?btn(action,s.id,action==='stk'?'Gérer':'Déclarer'):'',s.compte&&+s.q<=+s.seuil?'bad':'mu')).join('');
// Illustrations : une photo de la maison si elle existe, sinon un dessin selon le nom ou la catégorie
const ICAT={'Jus naturels':'🧃','Sodas & eau':'🥤','Canettes':'🥫','Bières & autres':'🍺','Champagnes':'🍾','Apéritifs & spiritueux':'🥃','Vins rouges':'🍷','Vins blancs':'🥂',Salades:'🥗',Accompagnements:'🍟',Fritures:'🍗',Panés:'🍤',Brochettes:'🍢',Grillades:'🔥',Planches:'🍱',Suppléments:'🧀',Pizzas:'🍕',Burgers:'🍔',Chawarmas:'🌯',Combos:'🍱','Spécialités Kettle':'👨‍🍳',Spaghettis:'🍝',Sautés:'🥘',Spécialités:'👨‍🍳','Plats africains':'🍛',Soupes:'🍲'};
const IMOT=[[/^combo pizza/,'🍕'],[/^combo hamburger/,'🍔'],[/^combo chawarma/,'🌯'],[/eau minerale/,'💧'],[/bissap/,'🌺'],[/coco|milk|baileys/,'🥛'],[/martini/,'🍸'],[/pizza|margherita|parisienne|bolognaise$|4 saisons/,'🍕'],[/burger/,'🍔'],[/chawarma/,'🌯'],[/brochette/,'🍢'],[/spaghetti/,'🍝'],[/salade/,'🥗'],[/capitaine|poisson|carpe/,'🐟'],[/poulet|pintade|ailes?\b|cuisse/,'🍗'],[/lapin/,'🐇'],[/agneau|mouton|cabri|gigot|cotelette/,'🍖'],[/boeuf|bœuf|steak|jarret|viande|jambon/,'🥩'],[/frite/,'🍟'],[/alloco|banane|foutou/,'🍌'],[/riz|attieke|couscous|tchep|garba/,'🍚'],[/pain/,'🥖'],[/oeuf|œuf/,'🥚'],[/fromage/,'🧀'],[/champignon/,'🍄']];
const icone=x=>{if(x.r==='Boissons'&&!/eau minerale|bissap|milk|baileys|martini/.test(norm(x.nom)))return ICAT[x.cat]||'🥤';const n=norm(x.nom);return IMOT.find(([re])=>re.test(n))?.[1]||ICAT[x.cat]||(x.r==='Boissons'?'🥤':'🍽️')};
const TEINTE={Salades:'#dcefd4',Pizzas:'#fde3c8',Burgers:'#fbe6c2',Chawarmas:'#f6e7cd',Grillades:'#f9d9cc',Brochettes:'#f9d9cc',Soupes:'#f5e1c8','Plats africains':'#f8e8b8','Vins rouges':'#f3d3da','Vins blancs':'#f4efc8',Champagnes:'#f4ecc4','Bières & autres':'#fbeab5','Sodas & eau':'#d5e9f6',Canettes:'#d9e4f5','Jus naturels':'#fadbe6','Apéritifs & spiritueux':'#ecdcc8'};
const photo=id=>{const p=D.photos?.[id];return p&&p.startsWith('data:image/')?p:''};
const vignette=x=>photo(x.id)?`<img src="${esc(photo(x.id))}" alt="">`:`<i style="background:${TEINTE[x.cat]||'#fbe3cf'}">${icone(x)}</i>`;
const card=x=>{const n=lignesDe(x.id);return `<div class="card${n?' on':''}"><button data-a="add" data-v="${esc(x.id)}">${vignette(x)}<span>${esc(x.nom)}</span><b>${x.v.length>1?x.v.map(v=>Q(v.p)).join(' / ')+' F':x.v[0].p?F(x.v[0].p):'Prix à saisir'}</b></button>${n?`<em>${n}</em><button class="moins" data-a="minus" data-v="${esc(x.id)}" aria-label="Retirer un">−</button>`:''}</div>`};
const parts=s=>s.parts?.length?s.parts:[{m:s.pay,v:s.total}];
const barres=l=>{const m=Math.max(1,...l.map(x=>x[1]));return l.length?l.map(([n,v])=>`<div class="bar"><div><span>${esc(n)}</span><b>${F(v)}</b></div><i style="width:${Math.max(0,v)/m*100}%"></i></div>`).join(''):vide('Aucune donnée.')};
const colonnes=l=>{const m=Math.max(1,...l.map(x=>x[1]));return l.length?`<div class="cols">${l.map(([n,v])=>`<div title="${esc(n)} : ${F(v)}"><small>${v?Q(Math.round(v/100)/10)+'k':''}</small><i style="height:${v/m*120}px"></i><span>${esc(n)}</span></div>`).join('')}</div>`:vide('Aucune vente sur la période.')};
function evolution(){const t={};
 if(period===1){D.sales.forEach(v=>{const h=new Date(v.paye_t).getUTCHours();t[h]=(t[h]||0)+ +v.total});return Object.keys(t).map(Number).sort((a,b)=>(a+20)%24-(b+20)%24).map(h=>[h+'h',t[h]])}
 return [...Array(period)].map((_,i)=>{const d=new Date(new Date(date+'T12:00Z').getTime()-(period-1-i)*864e5).toISOString().slice(0,10);return[d.slice(8)+'/'+d.slice(5,7),sum(D.sales.filter(v=>v.paye_jour===d),v=>v.total)]})}
const V={
 dash(){const s=stats(),k=(t,v)=>`<div>${t}<b>${v}</b></div>`,att=D.users.filter(u=>u.role==='aucun').length;
  const best=Object.entries(s.top).sort((a,b)=>b[1].m-a[1].m).slice(0,8),dc=sum(D.closday,c=>c.data.ecart);
  return `${att?`<div class="note">👤 ${att} compte(s) en attente d’un accès (onglet Équipe).</div>`:''}${s.low.length?`<div class="note bad">⚠️ Stock bas : ${s.low.map(x=>esc(x.nom)+' ('+Q(x.q)+')').join(', ')}</div>`:''}${periodBar()}
  <div class="kpi" style="margin-top:8px">${k('Chiffre d’affaires',F(s.ca))}${k('Dépenses',F(s.dt))}${k('Achats de stock',F(s.ach))}${k('Marge brute estimée',F(s.marge))}${k('Bénéfice estimé',F(s.benef))}${k('Espèces encaissées',F(s.pay['Espèces']))}${k('Mobile Money',F((s.pay['Orange Money']||0)+(s.pay['Moov Money']||0)))}${k('Valeur du stock',F(s.val))}${k('Pertes et sorties',F(s.pertes))}${k('Écarts d’inventaire',F(s.ecarts))}${k('Écarts de caisse',F(dc))}${k('Tickets annulés',D.annul.length)}</div>
  ${s.sansCout?`<p class="mu">${s.sansCout} article(s) sans coût d’achat : la marge est surestimée.</p>`:''}
  <div class="act">${btn('recap','','🖨️ Ticket récap',1)}${btn('csv','','⬇️ Ventes CSV')}${btn('backup','','💾 Sauvegarde')}</div>
  <div class="charts">
  <section><h2>${period===1?'Ventes par heure':'Ventes par jour'}</h2>${colonnes(evolution())}</section>
  <section><h2>Moyens de paiement</h2>${barres(Object.entries(s.pay).filter(x=>x[0]!=='Offert'))}</section>
  <section><h2>Cuisine et boissons</h2>${barres(['Cuisine','Boissons'].map(k=>[k,sum(s.v.filter(v=>v.pay!=='Offert').flatMap(v=>v.lines).filter(l=>l.r===k),l=>l.n*l.p)]))}</section>
  <section><h2>Recettes et sorties d’argent</h2>${barres([['Recettes',s.ca],['Dépenses',s.dt],['Achats de stock',s.ach]])}</section>
  <section><h2>Produits les plus vendus</h2>${barres(best.map(([n,t])=>[n+' ×'+t.n,t.m]))}</section>
  <section><h2>Encaissements par caissier</h2>${barres(Object.entries(s.emp))}</section>
  <section><h2>Commandes par employé</h2>${barres(Object.entries(s.srv).map(([n,o])=>[n,o.m]))}</section></div>
  <h2>Arrêts de caisse</h2>${D.closday.map(c=>row(esc(c.par)+' · '+H(c.t),'Écart '+F(c.data.ecart),btn('closure',c.id,'Ticket'),+c.data.ecart<0?'bad':'mu')).join('')||vide()}`},
 valid(){const T={modification:'Modification de vente',prix:'Changement de prix',annulation:'Annulation',compte:'Compte'};return `<div class="note">${can('proprietaire')?'Approuvez ou refusez. Un refus rétablit la situation d’avant, sauf pour une modification de vente : il enregistre seulement votre désaccord.':'Le propriétaire contrôle ici les prix, annulations, ventes et comptes modifiés.'}</div>${D.val.map(v=>row(esc(v.libelle),`${T[v.type]} · ${esc(v.par)} · ${H(v.t)} · ${v.statut==='attente'?'en attente':esc(v.statut==='validee'?'approuvé':'refusé')+' par '+esc(v.decide_par)}`,v.statut==='attente'&&can('proprietaire')?btn('yes',v.id,'✔️')+btn('no',v.id,'✖️'):'')).join('')||vide()}`},
 vente(){const pay=can('caissier',...GERE),liste=filtered().filter(x=>!x.off);
  const cats=['Tout',...new Set(items().filter(x=>x.r===rayon).map(x=>x.cat))];
  return `<div class="pos"><section>
  <div class="chips">${cmd?btn('newcmd','','➕ Nouvelle commande'):''}${D.open.map(c=>btn('open',c.id,`${N(c.num)} · ${esc(c.tbl)} · ${F(c.total)}`,cmd?.id===c.id)).join('')}</div>
  ${cmd?`<div class="note">Ajout à la commande ${N(cmd.num)} (${esc(cmd.tbl)}). <div class="act">${btn('ticket',cmd.id,'🖨️ Ticket')}${pay?btn('payform',cmd.id,'💰 Encaisser',1):''}${btn('editsale',cmd.id,'✏️ Modifier')}${btn('askcancel',cmd.id,'❌ Annuler')}</div></div>`:''}
  ${searchBox()}${can('barman')?'':rayons()}
  <div class="cats">${cats.map(c=>`<button class="${c===cat?'on':''}" data-a="cat" data-v="${esc(c)}"><i>${c==='Tout'?'⭐':ICAT[c]||'🍽️'}</i><span>${esc(c)}</span></button>`).join('')}</div>
  <div class="cards">${liste.map(card).join('')||vide('Aucun article.')}</div>${can('serveur','barman')&&D.mine.length?`<h2>Mes ventes payées du jour</h2>${D.mine.map(saleRow).join('')}`:''}</section>
  <aside><h2>${cmd?'Ajout à '+N(cmd.num):'Commande en cours'}</h2>${cart.length?byRay(cart,(l,i)=>`<div class="row"><div>${esc(l.nom)}<div class="mu">${F(l.p*l.n)}</div></div>${btn('pless',i,'−')}<b>${l.n}</b>${btn('pmore',i,'+')}</div>`)+`<h2>Total : ${F(total())}</h2><div class="act">${btn('cart','','Valider la commande',1)}</div><div class="act">${btn('clear','','Vider')}</div>`:'<p class="mu">Touchez un article pour l’ajouter.</p>'}</aside></div>`},
 prep(){return `<h2>À préparer et servir</h2>${D.prep.map(o=>`<div class="row"><div><strong>${N(o.num)} · ${esc(o.tbl)}</strong> · ${o.rayon}<div>${o.lignes.map(l=>l.n+' × '+esc(l.nom)).join('<br>')}</div><div class="mu">${H(o.t)} · ${esc(o.par)}</div></div>${btn('serve',o.id+'|'+o.rayon,'✅ Servi',1)}</div>`).join('')||vide('Rien à préparer.')}`},
 caisse(){const v=D.mine,e=D.etat;return `<div class="kpi"><div>Total en caisse<b>${F(e.disponible)}</b></div><div>Espèces encaissées<b>${F(e.especes)}</b></div><div>Dépenses payées<b>${F(e.depenses)}</b></div><div>Toutes ventes<b>${F(sum(v,s=>s.total))}</b></div></div>
  <h2>Commandes à encaisser</h2>${D.open.map(c=>row(`${N(c.num)} · ${esc(c.tbl)}`,esc(c.par),`<strong>${F(c.total)}</strong>${btn('ticket',c.id,'Ticket')}${btn('payform',c.id,'Encaisser',1)}`)).join('')||vide('Aucune.')}
  <div class="act">${btn('closeform','','🔒 Clôture de caisse',1)}${can(...GERE)?btn('recap','','🖨️ Récap de la soirée'):''}</div>
  <h2>Ventes en caisse</h2>${v.map(saleRow).join('')||vide()}
  <h2>Mes clôtures</h2>${D.clos.map(c=>row(H(c.t),'Écart '+F(c.data.ecart),btn('closure',c.id,'Ticket'))).join('')||vide()}`},
 ventes(){return periodBar()+`<h2>Ventes</h2>${D.sales.map(saleRow).join('')||vide()}<h2>Annulations</h2>${D.annul.map(saleRow).join('')||vide()}`},
 stock(){const w=can('magasinier',...GERE),att=D.decl.filter(d=>d.statut==='attente');
  return `${att.length&&w?`<h2>Déclarations à contrôler</h2>${att.map(d=>row(`${esc(d.type)} : ${esc(d.nom)} · ${Q(d.q)}`,`${esc(d.par)} · ${H(d.t)} ${esc(d.motif||'')}`,btn('dok',d.id,'✔️')+btn('dno',d.id,'✖️'))).join('')}`:''}
  ${w?`<div class="act">${btn('newstock','','+ Nouvel article')}${btn('inv','','📋 Inventaire',1)}</div>`:'<div class="note">Consultation seule.</div>'}${rayons()}${stockRows(D.stock,w?'stk':'')}
  <h2>Historique</h2>${D.moves.map(m=>row(esc(m.nom),`${H(m.t)} · ${({in:'Entrée',out:'Sortie',set:'Inventaire'})[m.op]} · ${esc(m.par)} ${esc(m.motif||'')}${+m.cout?' · '+F(m.cout):''}`,`<span class="${+m.d<0?'bad':''}">${+m.d>0?'+':''}${Q(m.d)} → ${Q(m.q)}</span>`)).join('')||vide()}`},
 mystock(){const decl=can('barman','cuisinier');if(decl)rayon=me.role==='barman'?'Boissons':'Cuisine';else rayon='Boissons';
  return `<div class="note">${decl?'Déclarez consommations, pertes et comptages. Le responsable du stock les contrôle.':'Disponibilité des boissons.'}</div>${stockRows(D.dispo,decl?'declform':'')}${decl?`<h2>Mes déclarations</h2>${D.decl.map(d=>row(`${esc(d.type)} : ${esc(d.nom)} · ${Q(d.q)}`,`${H(d.t)} · ${({attente:'en attente',validee:'validée',refusee:'refusée'})[d.statut]}`)).join('')||vide()}`:''}`},
 dep(){return `${can(...GERE)?`<div class="kpi"><div>Total en caisse<b>${F(D.etat?.disponible)}</b></div></div>`:''}${can(...GERE)?`<h2>Nouvelle dépense</h2><label>Catégorie</label><select id="ec">${CATS.map(c=>`<option>${c}</option>`).join('')}</select><label>Libellé</label><input id="el"><label>Montant (F)</label><input id="em2" type="number" inputmode="numeric"><label>Référence du justificatif (facture, reçu)</label><input id="ej"><label>ou photo du justificatif</label><input id="ep" type="file" accept="image/*"><label>Payée avec l’argent de la caisse ?</label><select id="ek"><option value="1">Oui, déduire de la caisse (${F(D.etat?.disponible)})</option><option value="">Non, autre source</option></select><div class="act">${btn('expense','','Enregistrer',1)}</div>`:''}
  ${periodBar()}<h2>Dépenses · ${F(sum(D.exp.filter(e=>!e.annule),e=>e.montant))}</h2>${D.exp.map(e=>row(`${esc(e.libelle)} · ${F(e.montant)}`,`${esc(e.cat)} · ${H(e.t)} · ${esc(e.par)} · ${esc(e.justif||'')}${e.annule?' · ANNULÉE':''}`,(e.photo?btn('photo',e.id,'📎'):'')+(!e.annule&&can(...GERE)?btn('askdep',e.id,'Annuler'):''))).join('')||vide()}`},
 menu(){const w=can(...GERE);return searchBox()+(w?`<div class="act">${btn('edit','','+ Nouvel article',1)}</div>`:'')+catBar()+filtered().map(x=>row(esc(x.nom),x.v.map((v,i)=>{const c=cout(x)[i];return (v.n?esc(v.n)+' : ':'')+F(v.p)+(c?` (coût ${F(c)}, marge ${F(v.p-c)})`:'')}).join(' | ')+(x.off?' · indisponible':''),w?btn('edit',x.id,'Modifier'):'')).join('')},
 equipe(){return `${periodBar()}<h2>Employés</h2>${D.users.map(u=>row(esc(u.nom),`${ROLES[u.role]}${u.poste?' · '+esc(u.poste):''}${u.horaire?' · '+esc(u.horaire):''}<br>${esc(u.email)}`,u.id!==me.id&&can(...GERE)?btn('user',u.id,'Accès'):'')).join('')}
  <h2>Présences</h2>${D.pres.map(p=>row(esc(p.par),`Arrivée ${H(p.arrivee)} · ${p.depart?'départ '+H(p.depart):'en service'}`)).join('')||vide()}
  ${can(...GERE)?'<h2>Logo</h2><input id="lf" type="file" accept="image/*">':''}`},
 journal(){const O={menu:'Menu',stock:'Stock',profiles:'Compte',expenses:'Dépense',commandes:'Commande'},A_={INSERT:'création',UPDATE:'modification',DELETE:'suppression'};
  const clair=(k,v)=>k==='data'?`${v?.nom} : ${(v?.v||[]).map(x=>x.p+' F').join(' / ')}${v?.off?' (indisponible)':''}`:JSON.stringify(v)?.slice(0,80);
  const diff=(a,b)=>Object.keys({...a,...b}).filter(k=>k!=='lines').filter(k=>a&&b&&JSON.stringify(a[k])!==JSON.stringify(b[k])).map(k=>`${k==='data'?'Article':k} : ${clair(k,a[k])} → ${clair(k,b[k])}`);
  return `<h2>Journal des opérations</h2>${D.audit.map(j=>row(`${O[j.objet]||j.objet} · ${A_[j.op]} ${esc(j.nouveau?.nom||j.nouveau?.data?.nom||j.nouveau?.libelle||(j.nouveau?.num?N(j.nouveau.num):''))}`,`${H(j.t)} · ${esc(j.par)}<br>${diff(j.ancien,j.nouveau).map(esc).join('<br>')}`)).join('')||vide()}`}
};

/* ---------- commande ---------- */
const lignesDe=id=>cart.reduce((a,l)=>a+(l.item===id?l.n:0),0);
const drinkName=id=>items().find(x=>x.v.length===1&&x.v[0].c&&Object.keys(x.v[0].c).length===1&&x.v[0].c[id]===1)?.nom||id;
function step(){const{x,i,c}=pick,v=x.v[i];
 if(x.choix&&c===undefined)return open_(`<h2>${esc(x.choix.t)}</h2>${x.choix.o.map(id=>`<div class="act">${btn('choice',id,esc(drinkName(id)))}</div>`).join('')}<div class="act">${btn('close','','Annuler')}</div>`);
 if(!v.p&&!pick.prix)return open_(`<h2>${esc(x.nom)}</h2><label>Prix de vente (F)</label><input id="pv" type="number" inputmode="numeric"><div class="act">${btn('close','','Annuler')}${btn('price','','Ajouter',1)}</div>`);
 const l={item:x.id,v:i,choix:c,prix:pick.prix,n:1,p:v.p||pick.prix,r:x.r,nom:x.nom+(v.n?' ('+v.n+')':'')+(c?' + '+drinkName(c):'')};
 const same=cart.find(o=>o.nom===l.nom&&o.p===l.p);if(same)same.n++;else cart.push(l);lot=null;close_();render()}
const byRay=(lines,fn)=>['Cuisine','Boissons'].map(k=>{const h=lines.map((l,i)=>(l.r||'Cuisine')===k?fn(l,i):'').join('');return h?`<h2>${k}</h2>${h}`:''}).join('');
function showCart(){if(!cart.length){close_();return render()}
 open_(`<h2>${cmd?'Ajout à '+N(cmd.num):'Nouvelle commande'}</h2>${byRay(cart,(l,i)=>`<div class="row"><div>${esc(l.nom)}<div class="mu">${F(l.p*l.n)}</div></div>${btn('less',i,'−')}<b>${l.n}</b>${btn('more',i,'+')}</div>`)}
 <h2>Total : ${F(total())}</h2><label>Table / client</label><input id="tb" value="${esc(cmd?.tbl||table)}" ${cmd?'disabled':''} placeholder="Table 4">
 <div class="act">${btn('clear','','Vider')}${btn('close','','Fermer')}</div><div class="act">${btn('send','','📨 Envoyer en préparation',1)}${can('caissier',...GERE)?btn('sendpay','','💰 Encaisser maintenant'):''}</div>`)}
async function envoyer(){table=$('#tb').value.trim()||'Client';const id=cmd?.id||(pick.cid=pick.cid||crypto.randomUUID());lot=lot||crypto.randomUUID();
 const c=un(await rpc('commander',{p_id:id,p_lot:lot,p_table:table,p_lines:cart.map(({item,v,choix,prix,n})=>({item,v,choix,prix,n}))}));cart=[];table='';cmd=null;lot=null;pick=null;return c}
const vente_=id=>[...(D.open||[]),...(D.mine||[]),...(D.sales||[]),...(D.annul||[])].find(c=>c.id===id)||(pick?.c?.id===id?pick.c:null);
let aPayer=0;
function payForm(id){const c=vente_(id);aPayer=+c.total;open_(`<h2>Encaisser ${N(c.num)}</h2><p>${esc(c.tbl)} · <b>${F(c.total)}</b></p><p class="mu">Un seul moyen : touchez « Tout ». Pour combiner, saisissez le montant de chacun.</p>
 ${PAYS.map((p,i)=>`<label>${p}</label><div style="display:flex;gap:8px"><input class="mp" data-m="${p}" type="number" min="0" inputmode="numeric">${btn('tout',i,'Tout')}</div>`).join('')}
 <div class="note" id="reste" style="margin-top:10px"></div><div class="act">${btn('close','','Plus tard')}${btn('pay',c.id,'✅ Valider le paiement',1)}</div>${can(...GERE)?`<div class="act">${btn('offrir',c.id,'Offrir (gratuit)')}</div>`:''}`);calcul()}
function montants(){const l=[...dlg.querySelectorAll('.mp')].map(i=>({m:i.dataset.m,v:Math.max(0,+i.value||0)}));const autres=sum(l.filter(x=>x.m!=='Espèces'),x=>x.v),esp=l.find(x=>x.m==='Espèces').v,dues=Math.max(0,aPayer-autres);
 return{reste:aPayer-autres-esp,trop:autres>aPayer,monnaie:Math.max(0,esp-dues),recu:esp,parts:l.map(x=>x.m==='Espèces'?{m:x.m,v:Math.min(esp,dues)}:x).filter(x=>x.v>0)}}
function calcul(){const m=montants();$('#reste').textContent=m.trop?'Les montants hors espèces dépassent le total.':m.reste>0?'Reste à payer : '+F(m.reste):m.monnaie?'Monnaie à rendre : '+F(m.monnaie):'Paiement complet.'}
function modifForm(id){const c=vente_(id);open_(`<h2>Modifier ${N(c.num)}</h2>${c.statut==='payee'?'<div class="note">Cette vente est payée : après modification, il faudra l’encaisser de nouveau.</div>':''}
 ${c.lines.map(l=>`<div class="row"><div>${esc(l.nom)}<div class="mu">${F(l.p)}</div></div><input class="mq" type="number" min="0" value="${+l.n}" inputmode="numeric"></div>`).join('')}<p class="mu">Mettez 0 pour retirer une ligne.</p><label>Justification (obligatoire)</label><input id="mo">
 <div class="act">${btn('close','','Fermer')}${c.statut==='ouverte'?btn('addto',c.id,'➕ Ajouter des articles'):''}${btn('savemod',c.id,'Enregistrer',1)}</div>`)}

/* ---------- tickets ---------- */
const L=(a,b)=>`<div class="l"><span>${a}</span><span>${b}</span></div>`;
const head=t=>`<div class="c"><img src="${ticketLogo()}" alt=""><br><b>KETTLEHOUSE</b><br>Ouaga 2000 - vers Salitas<br>+226 77 34 33 88<br><b>${t}</b></div><hr>`;
let tk='';
function ticket(body,extra=''){tk=`<div class="tk">${body}</div>`;open_(tk+`<div class="act">${extra}${btn('close','','Fermer')}${btn('print','','🖨️ Imprimer',1)}</div>`)}
function billTicket(c,recu){const paid=c.statut==='payee';ticket(head(paid?'TICKET DE CAISSE':'ADDITION À PAYER')+L(H(c.paye_t||c.t),esc(c.tbl))+L(N(c.num),esc(c.par))+'<hr>'+c.lines.map(l=>L(l.n+' x '+esc(l.nom),F(l.n*l.p))).join('')+'<hr><b>'+L(paid?'TOTAL':'TOTAL À PAYER',F(c.total))+'</b>'+(paid?parts(c).map(p=>L(esc(p.m),F(p.v))).join('')+L('Caissier',esc(c.caissier)):'')+(recu>0?L('Reçu en espèces',F(recu))+L('Monnaie',F(recu-sum(parts(c).filter(p=>p.m==='Espèces'),p=>p.v))):'')+`<div class="c"><b>${c.statut==='annulee'?'*** ANNULÉ ***':paid?'Merci et à bientôt !':'*** NON PAYÉ ***'}</b></div>`,
 (!paid&&c.statut==='ouverte'&&can('caissier',...GERE)?btn('payform',c.id,'✅ Encaisser'):'')+(c.statut!=='annulee'?(c.closure_id?'':btn('editsale',c.id,'✏️ Modifier'))+btn('askcancel',c.id,'❌ Annuler la vente'):''))}
function summary(ventes){const v=ventes.filter(s=>s.statut==='payee'),pay={},art={};v.forEach(s=>{parts(s).forEach(p=>pay[p.m]=(pay[p.m]||0)+ +p.v);s.lines.forEach(l=>{const a=art[l.nom]||(art[l.nom]={n:0,m:0,r:l.r});a.n+=l.n;a.m+=l.n*l.p})});
 return L('Tickets payés',v.length)+L('Annulés',ventes.length-v.length)+'<b>'+L('TOTAL VENTES',F(sum(v,s=>s.total)))+'</b><hr>'+Object.entries(pay).map(([k,m])=>L(esc(k),F(m))).join('')+['Cuisine','Boissons'].map(k=>{const r=Object.entries(art).filter(([,a])=>a.r===k);return r.length?`<hr><b>${k.toUpperCase()}</b>`+r.map(([n,a])=>L(a.n+' x '+esc(n),F(a.m))).join(''):''}).join('')}
const depenses=d=>'<hr><b>DÉPENSES</b>'+(d.map(x=>L(esc(x.libelle),F(x.montant))).join('')||'<div>Aucune</div>')+'<b>'+L('TOTAL DÉPENSES',F(sum(d,x=>x.montant)))+'</b>';
function closureTicket(c){const d=c.data;ticket(head('CLÔTURE DE CAISSE N° '+c.id)+L(H(c.t),esc(c.par))+'<hr>'+summary(d.ventes)+depenses(d.depenses)+'<hr><b>TICKETS NON PAYÉS</b>'+(d.impayes.map(x=>L(N(x.num)+' '+esc(x.table),F(x.total))).join('')||'<div>Aucun</div>')+'<hr>'+L('Fond de caisse',F(d.fond))+L('Espèces attendues',F(d.attendu))+L('Espèces comptées',F(d.compte))+'<b>'+L('ÉCART',F(d.ecart))+'</b><br><br>Signature caissier :<br><br>Signature gestionnaire :<br><br>')}
function recapTicket(){const s=stats(),d=D.exp.filter(x=>!x.annule),fr=x=>x.split('-').reverse().join('/');ticket(head('RÉCAP '+(period>1?fr(depuis())+' - ':'')+fr(date))+summary([...D.sales,...D.annul])+depenses(d)+'<hr>'+L('Recettes',F(s.ca))+L('Achats de stock',F(s.ach))+(can('proprietaire','admin')?L('Marge brute estimée',F(s.marge))+L('Pertes et sorties',F(s.pertes))+'<b>'+L('BÉNÉFICE ESTIMÉ',F(s.benef))+'</b>':'')+'<hr>'+(D.closday.map(c=>L('Écart '+esc(c.par),F(c.data.ecart))).join('')||'<div>Aucune clôture</div>'))}

/* ---------- formulaires ---------- */
function editForm(){open_(`<h2>${ed.id?'Modifier':'Nouvel article'}</h2><label>Nom</label><input id="en" value="${esc(ed.nom)}"><label>Rayon</label><select id="er"><option>Cuisine</option><option ${ed.r==='Boissons'?'selected':''}>Boissons</option></select><label>Catégorie</label><input id="eca" value="${esc(ed.cat)}">
 ${ed.v.map((v,i)=>`<label>Format (facultatif)</label><input class="vn" value="${esc(v.n)}"><label>Prix (F)</label><input class="vp" type="number" value="${v.p}">
 <label>Fiche technique : consommé à chaque vente</label>${Object.entries(v.c||{}).map(([k,n])=>`<div class="row"><div>${esc(D.stock.find(s=>s.id===k)?.nom||k)} × ${Q(n)}</div>${btn('rmc',i+'|'+k,'Retirer')}</div>`).join('')}
 <select class="cs" data-i="${i}"><option value="">+ Ingrédient ou boisson…</option>${D.stock.map(s=>`<option value="${esc(s.id)}">${esc(s.nom)} (${esc(s.unit)})</option>`).join('')}</select><input class="cq" data-i="${i}" type="number" step="any" value="1">${btn('addc',i,'Ajouter à la fiche')}`).join('<hr>')}
 ${D.photos?`<label>Photo de l’article (facultatif)</label>${photo(ed.id)?`<img src="${esc(photo(ed.id))}" alt="" style="width:120px;border-radius:10px">`:''}<input id="ef" type="file" accept="image/*">`:''}<label>Disponibilité</label><select id="eo"><option value="">Disponible</option><option value="1" ${ed.off?'selected':''}>Indisponible</option></select><div class="act">${btn('close','','Annuler')}${btn('saveitem','','Enregistrer',1)}</div>`)}
function readEd(){ed.nom=$('#en').value.trim();ed.r=$('#er').value;ed.cat=$('#eca').value.trim()||'Divers';ed.off=!!$('#eo').value;const n=dlg.querySelectorAll('.vn'),p=dlg.querySelectorAll('.vp');ed.v.forEach((v,i)=>{v.n=n[i].value.trim();v.p=Math.max(0,+p[i].value||0)})}
function image(f,max,type){return new Promise((ok,ko)=>{const r=new FileReader();r.onload=()=>{const i=new Image();i.onload=()=>{const k=Math.min(1,max/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=i.width*k;c.height=i.height*k;c.getContext('2d').drawImage(i,0,0,c.width,c.height);ok(c.toDataURL(type,.6))};i.onerror=()=>ko(new Error('Image illisible'));i.src=r.result};r.readAsDataURL(f)})}
function download(name,data){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data]));a.download=name;a.click()}
const confirm_=(t,a,v)=>open_(`<p>${t}</p><div class="act">${btn('close','','Non')}${btn(a,v,'Oui',1)}</div>`);
const done=async(fn,msg)=>run(async()=>{await fn();close_();await refresh();if(msg)say(msg)});

/* ---------- actions ---------- */
const A={
 close:close_,print:()=>{$('#print').innerHTML=tk;window.print()},
 eye:()=>{const i=$('#pw'),v=i.type==='password',b=document.querySelector('[data-a=eye]');i.type=v?'text':'password';b.textContent=v?'🙈 Masquer':'👁 Afficher'},
 install:async()=>{if(invite){invite.prompt();await invite.userChoice;invite=null;return}say(/iPhone|iPad/.test(navigator.userAgent)?'Sur iPhone : ouvrez cette page dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».':'Ouvrez le menu ⋮ du navigateur, puis « Installer l’application ».')},
 signin:()=>run(async()=>{const r=await sb.auth.signInWithPassword({email:$('#em').value.trim(),password:$('#pw').value});if(r.error)return say('E-mail ou mot de passe incorrect.');await enter(r.data.user)}),
 reload:()=>location.reload(),mode:v=>{signup=v==='new';login()},
 signup:()=>{const nom=$('#nm').value.trim(),email=$('#em').value.trim(),password=$('#pw').value;if(!nom||!email||password.length<8)return say('Saisissez votre nom, votre e-mail et un mot de passe d’au moins 8 caractères.');run(async()=>{const r=await sb.auth.signUp({email,password,options:{data:{nom}}});if(r.error)return say(/not allowed|disabled/i.test(r.error.message)?'Les inscriptions sont fermées. Contactez le gestionnaire.':/registered/i.test(r.error.message)?'Cette adresse a déjà un compte.':r.error.message);signup=false;if(r.data.session)await enter(r.data.user);else{login();say('Compte créé. Confirmez votre adresse depuis l’e-mail reçu, puis connectez-vous.')}})},
 logout:async()=>{await sb.auth.signOut();location.reload()},
 clock:()=>run(async()=>{const m=un(await rpc('pointer'));await refresh();say(typeof m==='string'?m:m.pointer)}),
 tab:v=>{tab=v;search='';cat='Tout';if(me.role==='barman')rayon='Boissons';render();run(refresh)},rayon:v=>{rayon=v;cat='Tout';search='';render()},cat:v=>{cat=v;render()},period:v=>{period=+v;run(refresh)},cart:showCart,
 add:v=>{const x=items().find(m=>m.id===v);pick={x,i:0,cid:pick?.cid};if(x.v.length>1)open_(`<h2>${esc(x.nom)}</h2>${x.v.map((o,i)=>`<div class="act">${btn('variant',i,esc(o.n)+' · '+F(o.p))}</div>`).join('')}<div class="act">${btn('close','','Annuler')}</div>`);else step()},
 variant:v=>{pick.i=+v;step()},choice:v=>{pick.c=v;step()},price:()=>{const p=+$('#pv').value;if(p>0){pick.prix=p;step()}},
 more:v=>{table=$('#tb').value;cart[v].n++;lot=null;showCart();render()},less:v=>{table=$('#tb').value;if(--cart[v].n<1)cart.splice(v,1);lot=null;showCart();render()},
 pmore:v=>{cart[v].n++;lot=null;render()},pless:v=>{if(--cart[v].n<1)cart.splice(v,1);lot=null;render()},
 minus:v=>{const i=cart.map(l=>l.item).lastIndexOf(v);if(i>=0)A.pless(i)},
 clear:()=>{cart=[];table='';lot=null;close_();render()},
 newcmd:()=>{cmd=null;cart=[];lot=null;render()},open:v=>{cmd=D.open.find(c=>c.id===v);lot=null;render()},
 send:()=>run(async()=>{pick=pick||{};const c=await envoyer();billTicket(c);await refresh()}),
 sendpay:()=>run(async()=>{pick=pick||{};const c=await envoyer();await refresh();pick={c};payForm(c.id)}),
 payform:v=>payForm(v),
 tout:v=>{const l=[...dlg.querySelectorAll('.mp')];l.forEach(i=>i.value='');l[v].value=aPayer;calcul()},
 pay:v=>{const m=montants();if(m.trop||m.reste>0){calcul();return}run(async()=>{const c=un(await rpc('payer',{p_id:v,p_parts:m.parts,p_offert:false}));cmd=null;billTicket(c,m.monnaie?m.recu:0);await refresh()})},
 offrir:v=>run(async()=>{const c=un(await rpc('payer',{p_id:v,p_parts:[],p_offert:true}));cmd=null;billTicket(c);await refresh()}),
 editsale:v=>modifForm(v),
 addto:v=>{cmd=vente_(v);cart=[];lot=null;tab='vente';close_();render()},
 savemod:v=>{const n=[...dlg.querySelectorAll('.mq')].map(i=>Math.max(0,parseInt(i.value)||0)),m=$('#mo').value;run(async()=>{const c=un(await rpc('modifier',{p_id:v,p_n:n,p_motif:m}));cmd=null;pick={c};await refresh();billTicket(c)})},
 ticket:v=>billTicket(vente_(v)),
 serve:v=>{const[id,r]=v.split('|');done(()=>rpc('servir',{p_id:id,p_rayon:r}))},
 askcancel:v=>open_(`<h2>Annuler cette vente</h2><label>Justification (obligatoire)</label><input id="mo"><p class="mu">Ce qui a déjà été servi reste sorti du stock.</p><div class="act">${btn('close','','Non')}${btn('cancel',v,'Annuler le ticket',1)}</div>`),
 cancel:v=>{const m=$('#mo').value;done(async()=>{await rpc('annuler',{p_id:v,p_motif:m});cmd=null})},
 yes:v=>done(()=>rpc('decider',{p_id:+v,p_ok:true})),no:v=>confirm_('Refuser et rétablir la situation d’avant ?','dono',v),dono:v=>done(()=>rpc('decider',{p_id:+v,p_ok:false})),
 dok:v=>done(()=>rpc('traiter',{p_id:+v,p_ok:true})),dno:v=>done(()=>rpc('traiter',{p_id:+v,p_ok:false})),
 declform:v=>{const s=D.dispo.find(x=>x.id===v);open_(`<h2>${esc(s.nom)}</h2><label>Déclaration</label><select id="dt"><option>Consommation</option><option>Perte</option><option>Comptage</option></select><label>Quantité (${esc(s.unit)})</label><input id="dq" type="number" step="any" min="0"><label>Précision</label><input id="dmo"><div class="act">${btn('close','','Annuler')}${btn('declare',v,'Envoyer',1)}</div>`)},
 declare:v=>{const q=$('#dq').value;if(q==='')return;const o={p_id:v,p_type:$('#dt').value,p_q:+q,p_motif:$('#dmo').value};done(()=>rpc('declarer',o),'Déclaration envoyée au responsable du stock.')},
 stk:v=>{const s=D.stock.find(x=>x.id===v);open_(`<h2>${esc(s.nom)}</h2><p>En stock : <b>${Q(s.q)} ${esc(s.unit)}</b></p><label>Opération</label><select id="op"><option value="in">Entrée (réception)</option><option value="out">Sortie</option></select><label>Quantité</label><input id="qt" type="number" step="any" min="0"><label>Motif de la sortie</label><select id="mt"><option>Perte / casse</option><option>Consommation</option><option>Transfert</option><option>Périmé</option></select><label>Coût d’achat total de l’entrée (F)</label><input id="co" type="number"><label>Coût unitaire (F)</label><input id="cu" type="number" step="any" value="${+s.cu}"><label>Seuil d’alerte</label><input id="se" type="number" step="any" value="${+s.seuil}"><div class="act">${btn('close','','Annuler')}${btn('savestk',v,'Enregistrer',1)}</div>`)},
 savestk:v=>{const q=$('#qt').value,op=$('#op').value,s=D.stock.find(x=>x.id===v),cu=+$('#cu').value,o={p_id:v,p_op:op,p_q:q===''?null:+q,p_motif:op==='out'?$('#mt').value:null,p_cout:+$('#co').value||0,p_seuil:+$('#se').value||0,p_cu:cu===+s.cu?null:cu};done(()=>rpc('mouvement',o))},
 inv:()=>open_(`<h2>Inventaire ${rayon}</h2><p class="mu">Remplissez seulement ce que vous avez compté.</p>${D.stock.filter(s=>(s.grp==='Cuisine'?'Cuisine':'Boissons')===rayon).map(s=>`<div class="row"><div>${esc(s.nom)}<div class="mu">Théorique : ${Q(s.q)} ${esc(s.unit)}</div></div><input class="ct" data-i="${esc(s.id)}" type="number" step="any" min="0"></div>`).join('')}<div class="act">${btn('close','','Fermer')}${btn('saveinv','','Valider',1)}</div>`),
 saveinv:()=>{const e=[...dlg.querySelectorAll('.ct')].filter(i=>i.value!=='');done(async()=>{for(const i of e)await rpc('mouvement',{p_id:i.dataset.i,p_op:'set',p_q:+i.value})},e.length+' article(s) inventorié(s).')},
 newstock:()=>open_(`<h2>Nouvel article</h2><label>Nom</label><input id="nn"><label>Unité</label><select id="nu"><option>pièce</option><option>kg</option><option>litre</option><option>bouteille</option><option>portion</option><option>casier</option></select><label>Rayon</label><select id="ng"><option>Cuisine</option><option>Boissons</option></select><div class="act">${btn('close','','Annuler')}${btn('savenew','','Créer',1)}</div>`),
 savenew:()=>{const nom=$('#nn').value.trim();if(!nom)return;const o={id:crypto.randomUUID(),nom,unit:$('#nu').value,grp:$('#ng').value};done(async()=>{ok_(await sb.from('stock').insert(o));rayon=o.grp})},
 expense:()=>run(async()=>{const l=$('#el').value.trim(),m=+$('#em2').value,f=$('#ep').files[0];if(!l||!(m>0))return say('Saisissez un libellé et un montant.');await rpc('depense',{p_cat:$('#ec').value,p_libelle:l,p_montant:m,p_justif:$('#ej').value.trim(),p_photo:f?await image(f,900,'image/jpeg'):null,p_en_caisse:!!$('#ek').value});document.activeElement.blur();await refresh();say('Dépense enregistrée.')}),
 photo:v=>{const p=D.exp.find(e=>String(e.id)===v).photo;if(p.startsWith('data:image/'))open_(`<img src="${esc(p)}" alt="Justificatif" style="width:100%"><div class="act">${btn('close','','Fermer',1)}</div>`)},
 askdep:v=>confirm_('Annuler cette dépense ?','deldep',v),deldep:v=>done(()=>rpc('annuler_depense',{p_id:+v})),
 closeform:()=>open_(`<h2>Clôture de caisse</h2><p class="mu">Comptez l’argent avant de valider. L’opération est définitive.</p><label>Fond de caisse au départ (F)</label><input id="fo" type="number" value="0"><label>Espèces comptées (F)</label><input id="co" type="number"><div class="act">${btn('close','','Annuler')}${btn('doclose','','Valider',1)}</div>`),
 doclose:()=>{if($('#co').value==='')return;const f=+$('#fo').value,c=+$('#co').value;run(async()=>{const r=un(await rpc('cloturer',{p_fond:f,p_compte:c}));closureTicket(r);await refresh()})},
 closure:v=>closureTicket([...(D.closday||[]),...(D.clos||[])].find(c=>String(c.id)===v)),
 recap:recapTicket,
 user:v=>{const u=D.users.find(x=>x.id===v),ok=can('admin')?Object.keys(ROLES):['aucun','caissier','serveur','barman','cuisinier','magasinier'];if(!ok.includes(u.role))return say('Cet accès est réservé à l’administrateur.');
  open_(`<h2>${esc(u.email)}</h2><label>Nom</label><input id="un" value="${esc(u.nom)}"><label>Accès</label><select id="ur">${ok.map(k=>`<option value="${k}" ${u.role===k?'selected':''}>${ROLES[k]}</option>`).join('')}</select><label>Poste</label><input id="up" value="${esc(u.poste||'')}"><label>Horaires</label><input id="uh" value="${esc(u.horaire||'')}" placeholder="Ex. 16 h - 3 h"><div class="act">${btn('close','','Annuler')}${btn('saveuser',v,'Enregistrer',1)}</div>`)},
 saveuser:v=>{const o={p_id:v,p_nom:$('#un').value.trim(),p_role:$('#ur').value,p_poste:$('#up').value,p_horaire:$('#uh').value};done(()=>rpc('changer_acces',o))},
 edit:v=>{const x=items().find(m=>m.id===v);ed=x?structuredClone(x):{id:'',nom:'',cat:cat==='Tout'?'Divers':cat,r:rayon,v:[{n:'',p:0,c:{}}]};editForm()},
 addc:i=>{const k=dlg.querySelector(`.cs[data-i="${i}"]`).value,n=+dlg.querySelector(`.cq[data-i="${i}"]`).value;if(k&&n>0){readEd();(ed.v[i].c||(ed.v[i].c={}))[k]=n;editForm()}},
 rmc:v=>{const[i,k]=v.split('|');readEd();delete ed.v[i].c[k];editForm()},
 saveitem:()=>{readEd();if(!ed.nom)return;const{id,...data}=ed,f=$('#ef')?.files[0],nid=id||crypto.randomUUID();done(async()=>{ok_(await sb.from('menu').upsert({id:nid,data}));if(f){ok_(await sb.from('photos').upsert({id:nid,img:await image(f,360,'image/jpeg')}));D.photos=null}})},
 csv:()=>{const q=s=>'"'+String(s??'').replace(/^[=+\-@]/,"'$&").replace(/"/g,'""')+'"';const rows=[['Ticket','Date','Serveur','Caissier','Table','Paiement','Article','Quantité','Prix','Montant']];D.sales.forEach(s=>s.lines.forEach(l=>rows.push([N(s.num),H(s.paye_t),s.par,s.caissier,s.tbl,s.pay,l.nom,l.n,l.p,s.pay==='Offert'?0:l.n*l.p])));download('ventes-'+date+'.csv','\ufeff'+rows.map(r=>r.map(q).join(';')).join('\n'))},
 backup:()=>run(async()=>{const o={};for(const t of['menu','stock','moves','commandes','expenses','closures','presences','profiles','declarations','validations','audit'])o[t]=await all(t,q=>q.order('id'));download('sauvegarde-kettlehouse-'+jour()+'.json',JSON.stringify(o))})
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b&&sb)A[b.dataset.a](b.dataset.v)});
document.addEventListener('input',e=>{if(e.target.classList.contains('mp'))calcul();if(e.target.id==='q'){search=e.target.value;render()}});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='date'&&t.value){date=t.value;t.blur();run(refresh)}if(t.id==='lf'&&t.files[0])run(async()=>{ok_(await sb.from('config').upsert({id:'main',data:{logo:await image(t.files[0],256,'image/png')}}));await refresh();say('Logo enregistré.')})});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='pw')A[signup?'signup':'signin']()});
start();
