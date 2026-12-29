-- KettleHouse, organisation complète. Coller TOUT dans Supabase > SQL Editor > Run.
-- Les anciennes tables ne sont pas effacées : elles sont rangées dans un schéma "ancien_...".
-- Les comptes déjà créés sont conservés (vendeur devient caissier, manager devient magasinier).
do $$ declare t text; a text:='ancien_'||to_char(now(),'YYYYMMDDHH24MISS'); f record; begin
 execute 'create schema '||a;
 foreach t in array array['profiles','menu','stock','moves','closures','sales','expenses','held','config','commandes','declarations','presences','audit','validations'] loop
  if to_regclass('public.'||t) is not null then execute format('alter table public.%I set schema %I',t,a); end if;
 end loop;
 for f in select p.oid::regprocedure::text s from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in('mon_role','mon_nom','a','nouveau_profil','vendre','annuler_vente','mouvement','depense','annuler_depense','cloturer','couvre','emettre','encaisser','annuler_addition','ajouter_impayes') loop execute 'drop function '||f.s||' cascade'; end loop;
 if to_regclass(a||'.profiles') is not null then perform set_config('kh.ancien',a,false); end if;
end $$;
create sequence if not exists ticket_num;

create table profiles(id uuid primary key references auth.users on delete cascade, email text, nom text, poste text, horaire text,
 role text not null default 'aucun' check(role in('aucun','proprietaire','admin','gestionnaire','caissier','serveur','barman','cuisinier','magasinier')));
create table menu(id text primary key, data jsonb not null);
create table stock(id text primary key, nom text not null, unit text not null, grp text not null default 'Cuisine', q numeric not null default 0, seuil numeric not null default 5, cu numeric not null default 0, compte boolean not null default false);
create table moves(id bigint generated always as identity primary key, t timestamptz default now(), jour date default ((now()-interval '4 hours')::date), par text, stock_id text, nom text, op text, motif text, d numeric, q numeric, cout numeric default 0, valeur numeric default 0);
create table declarations(id bigint generated always as identity primary key, t timestamptz default now(), uid uuid, par text, stock_id text, nom text, type text, q numeric, motif text, statut text not null default 'attente', decide_par text);
create table closures(id bigint generated always as identity primary key, t timestamptz default now(), jour date default ((now()-interval '4 hours')::date), uid uuid, par text, data jsonb not null);
create table commandes(id uuid primary key, num bigint default nextval('ticket_num'), t timestamptz default now(), jour date default ((now()-interval '4 hours')::date), uid uuid, par text, tbl text, lines jsonb not null default '[]',
 statut text not null default 'ouverte', total numeric default 0, cout numeric default 0, pay text, paye_t timestamptz, paye_jour date, caissier_uid uuid, caissier text, motif text, closure_id bigint);
create table expenses(id bigint generated always as identity primary key, t timestamptz default now(), jour date default ((now()-interval '4 hours')::date), par text, cat text, libelle text not null, montant numeric not null check(montant>0), justif text, photo text, caisse_uid uuid, closure_id bigint, annule boolean default false);
create table presences(id bigint generated always as identity primary key, uid uuid, par text, jour date default ((now()-interval '4 hours')::date), arrivee timestamptz default now(), depart timestamptz);
create table config(id text primary key, data jsonb not null);
create table audit(id bigint generated always as identity primary key, t timestamptz default now(), par text, objet text, op text, ref text, ancien jsonb, nouveau jsonb);
create table validations(id bigint generated always as identity primary key, t timestamptz default now(), par text, type text, ref text, libelle text, ancien jsonb, statut text not null default 'attente', decide_par text);

create function mon_role() returns text language sql stable security definer set search_path=public as $$ select coalesce((select role from profiles where id=auth.uid()),'aucun') $$;
create function mon_nom() returns text language sql stable security definer set search_path=public as $$ select coalesce(nullif(nom,''),email) from profiles where id=auth.uid() $$;
create function a(variadic r text[]) returns boolean language sql stable security definer set search_path=public as $$ select mon_role()=any(r) $$;
create function exige(variadic r text[]) returns void language plpgsql security definer set search_path=public as $$ begin if not mon_role()=any(r) then raise exception 'Accès refusé pour votre profil'; end if; end $$;
create function nouveau_profil() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,email,nom) values(new.id,new.email,left(coalesce(nullif(trim(new.raw_user_meta_data->>'nom'),''),split_part(new.email,'@',1)),40)); return new; end $$;
create trigger nouveau_profil after insert on auth.users for each row execute function nouveau_profil();
insert into profiles(id,email,nom) select id,email,left(coalesce(nullif(trim(raw_user_meta_data->>'nom'),''),split_part(email,'@',1)),40) from auth.users;
do $$ declare a text:=current_setting('kh.ancien',true); begin
 if coalesce(a,'')<>'' then execute format('update public.profiles p set nom=o.nom, role=case o.role when ''vendeur'' then ''caissier'' when ''manager'' then ''magasinier'' else o.role end from %I.profiles o where o.id=p.id',a); end if;
end $$;

-- journal des opérations : auteur, date, anciennes et nouvelles valeurs
create function tracer() returns trigger language plpgsql security definer set search_path=public as $$
declare o jsonb; n jsonb; begin
 if tg_op<>'INSERT' then o:=to_jsonb(old)-'photo'; end if; if tg_op<>'DELETE' then n:=to_jsonb(new)-'photo'; end if;
 insert into audit(par,objet,op,ref,ancien,nouveau) values(coalesce(mon_nom(),'système'),tg_table_name,tg_op,coalesce(n->>'id',o->>'id'),o,n); return null;
end $$;
create trigger j after insert or update or delete on menu for each row execute function tracer();
create trigger j after update on stock for each row execute function tracer();
create trigger j after update or delete on profiles for each row execute function tracer();
create trigger j after insert or update or delete on expenses for each row execute function tracer();
create trigger j after insert or update or delete on commandes for each row execute function tracer();

create function prix_modifie() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if (select jsonb_agg(x->'p') from jsonb_array_elements(old.data->'v') x) is distinct from (select jsonb_agg(x->'p') from jsonb_array_elements(new.data->'v') x) and coalesce(current_setting('kh.retour',true),'')<>'1' then
  insert into validations(par,type,ref,libelle,ancien) values(mon_nom(),'prix',new.id,'Prix de '||(new.data->>'nom')||' : '||(select string_agg(x->>'p',' / ') from jsonb_array_elements(old.data->'v') x)||' → '||(select string_agg(x->>'p',' / ') from jsonb_array_elements(new.data->'v') x),old.data);
 end if; return new;
end $$;
create trigger prix after update on menu for each row execute function prix_modifie();

-- stock : déduit ce qui n'a pas encore été déduit pour les lignes d'un rayon (ou toutes)
create function deduire(l jsonb, p_rayon text) returns jsonb language plpgsql security definer set search_path=public as $$
declare x jsonb; out jsonb:='[]'; d int; k text; v text; begin
 for x in select * from jsonb_array_elements(l) loop
  if p_rayon is null or x->>'r'=p_rayon then
   d:=(x->>'n')::int-coalesce((x->>'deduit')::int,0);
   for k,v in select * from jsonb_each_text(coalesce(x->'c','{}')) loop update stock set q=round(q-v::numeric*d,3) where id=k; end loop;
   x:=x||jsonb_build_object('deduit',(x->>'n')::int);
  end if; out:=out||jsonb_build_array(x);
 end loop; return out;
end $$;

create function commander(p_id uuid, p_lot text, p_table text, p_lines jsonb) returns commandes language plpgsql security definer set search_path=public as $$
declare c commandes; l jsonb; m jsonb; v jsonb; n int; prix numeric; nom text; ch text; conso jsonb; neuf jsonb:='[]'; r text; begin
 perform exige('serveur','caissier','barman','gestionnaire','admin');
 insert into commandes(id,uid,par,tbl) values(p_id,auth.uid(),mon_nom(),p_table) on conflict(id) do nothing;
 select * into c from commandes where id=p_id for update;
 if exists(select 1 from jsonb_array_elements(c.lines) x where x->>'lot'=p_lot) then return c; end if;
 if c.statut<>'ouverte' then raise exception 'Cette commande est déjà clôturée'; end if;
 if mon_role()='serveur' and c.uid<>auth.uid() then raise exception 'Cette commande appartient à un autre serveur'; end if;
 if jsonb_array_length(p_lines)=0 then raise exception 'Commande vide'; end if;
 for l in select * from jsonb_array_elements(p_lines) loop
  select data into m from menu where id=l->>'item';
  if m is null or coalesce((m->>'off')::boolean,false) then raise exception 'Article indisponible'; end if;
  v:=m->'v'->((l->>'v')::int); n:=(l->>'n')::int; r:=coalesce(m->>'r','Cuisine');
  if v is null or n is null or n<1 then raise exception 'Ligne invalide'; end if;
  if mon_role()='barman' and r<>'Boissons' then raise exception 'Le bar ne commande que des boissons'; end if;
  prix:=(v->>'p')::numeric;
  if prix=0 then prix:=(l->>'prix')::numeric; if prix is null or prix<=0 then raise exception 'Prix manquant'; end if; end if;
  nom:=(m->>'nom')||case when coalesce(v->>'n','')<>'' then ' ('||(v->>'n')||')' else '' end; conso:=coalesce(v->'c','{}');
  if m ? 'choix' then ch:=l->>'choix';
   if ch is null or not (m->'choix'->'o') ? ch then raise exception 'Choix de boisson manquant'; end if;
   conso:=jsonb_set(conso,array[ch],to_jsonb(coalesce((conso->>ch)::numeric,0)+1));
   nom:=nom||' + '||coalesce((select s.nom from stock s where s.id=ch),ch);
  end if;
  neuf:=neuf||jsonb_build_object('lot',p_lot,'nom',nom,'p',prix,'n',n,'r',r,'c',conso,'servi',0,'deduit',0);
 end loop;
 update commandes set lines=lines||neuf, total=total+(select sum((x->>'p')::numeric*(x->>'n')::int) from jsonb_array_elements(neuf) x) where id=p_id returning * into c;
 return c;
end $$;

create function preparation() returns table(id uuid,num bigint,tbl text,par text,t timestamptz,rayon text,lignes jsonb) language sql stable security definer set search_path=public as $$
 select c.id,c.num,c.tbl,c.par,c.t,x->>'r',jsonb_agg(jsonb_build_object('nom',x->>'nom','n',(x->>'n')::int-(x->>'servi')::int))
 from commandes c, jsonb_array_elements(c.lines) x
 where a('cuisinier','barman','gestionnaire','admin') and c.statut<>'annulee' and c.jour>=(now()-interval '4 hours')::date-1 and (x->>'servi')::int<(x->>'n')::int
  and (a('gestionnaire','admin') or x->>'r'=case mon_role() when 'barman' then 'Boissons' else 'Cuisine' end)
 group by c.id,x->>'r' order by c.t $$;

create function servir(p_id uuid, p_rayon text) returns void language plpgsql security definer set search_path=public as $$
declare c commandes; begin
 perform exige('cuisinier','barman','gestionnaire','admin');
 if (mon_role()='cuisinier' and p_rayon<>'Cuisine') or (mon_role()='barman' and p_rayon<>'Boissons') then raise exception 'Ce n’est pas votre rayon'; end if;
 select * into c from commandes where id=p_id for update; if not found or c.statut='annulee' then raise exception 'Commande annulée'; end if;
 update commandes set lines=(select jsonb_agg(case when x->>'r'=p_rayon then x||jsonb_build_object('servi',(x->>'n')::int) else x end order by o) from jsonb_array_elements(deduire(c.lines,p_rayon)) with ordinality e(x,o)) where id=p_id;
end $$;

create function cout_de(l jsonb) returns numeric language sql stable security definer set search_path=public as $$
 select coalesce(round(sum((e.value)::numeric*(x->>'n')::int*s.cu)),0) from jsonb_array_elements(l) x, jsonb_each_text(coalesce(x->'c','{}')) e, stock s where s.id=e.key $$;

create function payer(p_id uuid, p_pay text) returns commandes language plpgsql security definer set search_path=public as $$
declare c commandes; begin
 perform exige('caissier','gestionnaire','admin');
 if p_pay not in('Espèces','Orange Money','Moov Money','Carte bancaire','Offert') then raise exception 'Paiement inconnu'; end if;
 if p_pay='Offert' and not a('gestionnaire','admin') then raise exception 'Seul le gestionnaire peut offrir'; end if;
 select * into c from commandes where id=p_id for update; if not found then raise exception 'Commande inconnue'; end if;
 if c.statut='payee' then return c; end if;
 if c.statut<>'ouverte' then raise exception 'Commande annulée'; end if;
 update commandes set lines=deduire(c.lines,null), cout=cout_de(c.lines), total=case when p_pay='Offert' then 0 else total end, statut='payee', pay=p_pay, paye_t=now(), paye_jour=(now()-interval '4 hours')::date, caissier_uid=auth.uid(), caissier=mon_nom() where id=p_id returning * into c;
 return c;
end $$;

create function annuler(p_id uuid, p_motif text) returns void language plpgsql security definer set search_path=public as $$
declare c commandes; x jsonb; k text; v text; d int; out jsonb:='[]'; begin
 perform exige('gestionnaire','admin');
 if length(trim(coalesce(p_motif,'')))<3 then raise exception 'Le motif d’annulation est obligatoire'; end if;
 select * into c from commandes where id=p_id for update; if not found or c.statut='annulee' then return; end if;
 -- ce qui a été servi reste consommé ; le reste retourne en stock
 for x in select * from jsonb_array_elements(c.lines) loop
  d:=(x->>'deduit')::int-(x->>'servi')::int;
  if d>0 then for k,v in select * from jsonb_each_text(coalesce(x->'c','{}')) loop update stock set q=round(q+v::numeric*d,3) where id=k; end loop; end if;
  out:=out||jsonb_build_array(x||jsonb_build_object('deduit',(x->>'servi')::int));
 end loop;
 update commandes set statut='annulee', motif=p_motif, lines=out where id=p_id;
 insert into validations(par,type,ref,libelle,ancien) values(mon_nom(),'annulation',p_id::text,'Annulation du ticket N° '||c.num||' ('||c.total||' F) : '||p_motif,jsonb_build_object('statut',c.statut));
end $$;

create function mouvement(p_id text, p_op text, p_q numeric, p_motif text default null, p_cout numeric default 0, p_seuil numeric default null, p_cu numeric default null) returns void language plpgsql security definer set search_path=public as $$
declare s stock; nq numeric; ncu numeric; begin
 perform exige('magasinier','gestionnaire','admin');
 select * into s from stock where id=p_id for update; if not found then raise exception 'Article inconnu'; end if;
 if p_seuil is not null or p_cu is not null then update stock set seuil=coalesce(p_seuil,seuil), cu=greatest(coalesce(p_cu,cu),0) where id=p_id returning * into s; end if;
 if p_q is null then return; end if;
 if p_q<0 or p_op not in('in','out','set') then raise exception 'Quantité invalide'; end if;
 if p_op='out' and coalesce(trim(p_motif),'')='' then raise exception 'Toute sortie doit être justifiée'; end if;
 nq:=case p_op when 'set' then p_q when 'in' then s.q+p_q else s.q-p_q end; ncu:=s.cu;
 if p_op='in' and p_q>0 and p_cout>0 then ncu:=round((greatest(s.q,0)*case when s.cu>0 then s.cu else p_cout/p_q end+p_cout)/(greatest(s.q,0)+p_q),2); end if;
 update stock set q=round(nq,3), cu=ncu, compte=true where id=p_id;
 insert into moves(par,stock_id,nom,op,motif,d,q,cout,valeur) values(mon_nom(),p_id,s.nom,p_op,p_motif,round(nq-s.q,3),round(nq,3),case when p_op='in' then greatest(coalesce(p_cout,0),0) else 0 end,round((nq-s.q)*ncu));
end $$;

-- disponibilité sans les coûts, pour caisse, cuisine et bar
create function dispo() returns table(id text,nom text,unit text,grp text,q numeric,seuil numeric,compte boolean) language sql stable security definer set search_path=public as $$
 select id,nom,unit,grp,q,seuil,compte from stock where a('caissier','barman','cuisinier') and (mon_role()='caissier' and grp<>'Cuisine' or mon_role()='barman' and grp<>'Cuisine' or mon_role()='cuisinier' and grp='Cuisine') order by nom $$;

create function declarer(p_id text, p_type text, p_q numeric, p_motif text) returns void language plpgsql security definer set search_path=public as $$
declare s stock; begin
 perform exige('cuisinier','barman');
 select * into s from stock where id=p_id; if not found or (mon_role()='cuisinier')<>(s.grp='Cuisine') then raise exception 'Article hors de votre rayon'; end if;
 if p_q is null or p_q<0 or p_type not in('Consommation','Perte','Comptage') then raise exception 'Déclaration invalide'; end if;
 insert into declarations(uid,par,stock_id,nom,type,q,motif) values(auth.uid(),mon_nom(),p_id,s.nom,p_type,p_q,p_motif);
end $$;
create function traiter(p_id bigint, p_ok boolean) returns void language plpgsql security definer set search_path=public as $$
declare d declarations; begin
 perform exige('magasinier','gestionnaire','admin');
 select * into d from declarations where id=p_id and statut='attente' for update; if not found then return; end if;
 if p_ok then perform mouvement(d.stock_id,case when d.type='Comptage' then 'set' else 'out' end,d.q,d.type||' déclarée par '||d.par||coalesce(' : '||nullif(d.motif,''),'')); end if;
 update declarations set statut=case when p_ok then 'validee' else 'refusee' end, decide_par=mon_nom() where id=p_id;
end $$;

create function depense(p_cat text, p_libelle text, p_montant numeric, p_justif text, p_photo text, p_caisse uuid) returns void language plpgsql security definer set search_path=public as $$
begin
 perform exige('gestionnaire','admin');
 if coalesce(trim(p_libelle),'')='' then raise exception 'Libellé manquant'; end if;
 if coalesce(trim(p_justif),'')='' and p_photo is null then raise exception 'Un justificatif est obligatoire (référence ou photo)'; end if;
 insert into expenses(par,cat,libelle,montant,justif,photo,caisse_uid) values(mon_nom(),p_cat,p_libelle,p_montant,p_justif,p_photo,p_caisse);
end $$;
create function annuler_depense(p_id bigint) returns void language plpgsql security definer set search_path=public as $$
begin perform exige('gestionnaire','admin'); update expenses set annule=true where id=p_id and closure_id is null; if not found then raise exception 'Dépense déjà comprise dans une clôture'; end if; end $$;

create function cloturer(p_fond numeric, p_compte numeric) returns closures language plpgsql security definer set search_path=public as $$
declare c closures; cid bigint; d jsonb; esp numeric; dep numeric; begin
 perform exige('caissier','gestionnaire','admin');
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
 if p_compte is null or p_compte<0 or coalesce(p_fond,0)<0 then raise exception 'Montant invalide'; end if;
 insert into closures(uid,par,data) values(auth.uid(),mon_nom(),'{}') returning id into cid;
 update commandes set closure_id=cid where caissier_uid=auth.uid() and statut in('payee','annulee') and closure_id is null;
 update expenses set closure_id=cid where caisse_uid=auth.uid() and closure_id is null;
 select coalesce(sum(total),0) into esp from commandes where closure_id=cid and statut='payee' and pay='Espèces';
 select coalesce(sum(montant),0) into dep from expenses where closure_id=cid and not annule;
 d:=jsonb_build_object('fond',coalesce(p_fond,0),'compte',p_compte,'attendu',coalesce(p_fond,0)+esp-dep,'ecart',p_compte-(coalesce(p_fond,0)+esp-dep),
  'ventes',coalesce((select jsonb_agg(jsonb_build_object('pay',pay,'total',total,'statut',statut,'lines',lines)) from commandes where closure_id=cid),'[]'),
  'depenses',coalesce((select jsonb_agg(jsonb_build_object('libelle',libelle,'montant',montant)) from expenses where closure_id=cid and not annule),'[]'),
  'impayes',coalesce((select jsonb_agg(jsonb_build_object('num',num,'table',tbl,'total',total) order by num) from commandes where statut='ouverte'),'[]'));
 update closures set data=d where id=cid returning * into c; return c;
end $$;

create function changer_acces(p_id uuid, p_nom text, p_role text, p_poste text, p_horaire text) returns void language plpgsql security definer set search_path=public as $$
declare o profiles; op text[]:=array['aucun','caissier','serveur','barman','cuisinier','magasinier']; begin
 perform exige('gestionnaire','admin');
 if p_id=auth.uid() then raise exception 'Vous ne pouvez pas modifier votre propre accès'; end if;
 select * into o from profiles where id=p_id for update;
 if mon_role()='gestionnaire' and not (o.role=any(op) and p_role=any(op)) then raise exception 'Cet accès est réservé à l’administrateur'; end if;
 update profiles set nom=p_nom, role=p_role, poste=p_poste, horaire=p_horaire where id=p_id;
 if o.role<>p_role then insert into validations(par,type,ref,libelle,ancien) values(mon_nom(),'compte',p_id::text,'Accès de '||p_nom||' : '||o.role||' → '||p_role,jsonb_build_object('role',o.role)); end if;
end $$;

create function decider(p_id bigint, p_ok boolean) returns void language plpgsql security definer set search_path=public as $$
declare v validations; c commandes; begin
 perform exige('proprietaire');
 select * into v from validations where id=p_id and statut='attente' for update; if not found then return; end if;
 if not p_ok then
  if v.type='prix' then perform set_config('kh.retour','1',true); update menu set data=v.ancien where id=v.ref; perform set_config('kh.retour','',true);
  elsif v.type='compte' then update profiles set role=v.ancien->>'role' where id=v.ref::uuid;
  else select * into c from commandes where id=v.ref::uuid for update;
   update commandes set statut=v.ancien->>'statut', motif=null, lines=case when v.ancien->>'statut'='payee' then deduire(c.lines,null) else c.lines end where id=c.id;
  end if;
 end if;
 update validations set statut=case when p_ok then 'validee' else 'refusee' end, decide_par=mon_nom() where id=p_id;
end $$;

create function pointer() returns text language plpgsql security definer set search_path=public as $$
declare p presences; begin
 if mon_role()='aucun' then raise exception 'Accès refusé'; end if;
 select * into p from presences where uid=auth.uid() and depart is null and arrivee>now()-interval '24 hours' order by id desc limit 1;
 if found then update presences set depart=now() where id=p.id; return 'Départ enregistré'; end if;
 insert into presences(uid,par) values(auth.uid(),mon_nom()); return 'Arrivée enregistrée';
end $$;

do $$ declare t text; begin foreach t in array array['profiles','menu','stock','moves','declarations','closures','commandes','expenses','presences','config','audit','validations'] loop execute format('alter table %I enable row level security',t); end loop; end $$;
create policy l on profiles for select using(id=auth.uid() or a('proprietaire','gestionnaire','admin'));
create policy l on menu for select using(mon_role()<>'aucun');
create policy c on menu for insert with check(a('gestionnaire','admin'));
create policy m on menu for update using(a('gestionnaire','admin'));
create policy l on stock for select using(a('proprietaire','gestionnaire','admin','magasinier'));
create policy c on stock for insert with check(a('magasinier','gestionnaire','admin') and q=0);
create policy l on moves for select using(a('proprietaire','gestionnaire','admin','magasinier'));
create policy l on declarations for select using(a('proprietaire','gestionnaire','admin','magasinier') or uid=auth.uid());
create policy l on commandes for select using(a('proprietaire','gestionnaire','admin','caissier') or (a('serveur','barman') and uid=auth.uid()));
create policy l on closures for select using(a('proprietaire','gestionnaire','admin') or (a('caissier') and uid=auth.uid()));
create policy l on expenses for select using(a('proprietaire','gestionnaire','admin'));
create policy l on presences for select using(a('proprietaire','gestionnaire','admin') or uid=auth.uid());
create policy l on audit for select using(a('proprietaire','gestionnaire','admin'));
create policy l on validations for select using(a('proprietaire','gestionnaire','admin'));
create policy l on config for select using(true);
create policy c on config for insert with check(a('gestionnaire','admin'));
create policy m on config for update using(a('gestionnaire','admin'));
revoke all on all tables in schema public from anon,authenticated;
grant usage on schema public to anon,authenticated;
grant select on all tables in schema public to authenticated;
grant insert,update on menu,config to authenticated;
grant insert on stock to authenticated;
grant select on config to anon;
revoke execute on all functions in schema public from public,anon,authenticated;
grant execute on function mon_role(),mon_nom(),a(text[]),commander(uuid,text,text,jsonb),preparation(),servir(uuid,text),payer(uuid,text),annuler(uuid,text),mouvement(text,text,numeric,text,numeric,numeric,numeric),dispo(),declarer(text,text,numeric,text),traiter(bigint,boolean),depense(text,text,numeric,text,text,uuid),annuler_depense(bigint),cloturer(numeric,numeric),changer_acces(uuid,text,text,text,text),decider(bigint,boolean),pointer() to authenticated;

-- Articles de stock
insert into stock(id,nom,unit,grp,seuil) values
('jus-gingembre','Jus Gingembre','portion','Boissons',5),
('jus-bissap','Jus Bissap','portion','Boissons',5),
('jus-tedo','Jus Tédo','portion','Boissons',5),
('jus-tamarin','Jus Tamarin','portion','Boissons',5),
('fanta','Fanta','bouteille','Boissons',6),
('coca-cola','Coca-Cola','bouteille','Boissons',6),
('xxl','XXL','bouteille','Boissons',6),
('malta','Malta','bouteille','Boissons',6),
('dafani','Dafani','bouteille','Boissons',6),
('bravo','Bravo','bouteille','Boissons',6),
('eau-minerale-0-5-l','Eau minérale 0,5 L','bouteille','Boissons',6),
('eau-minerale-1-5-l','Eau minérale 1,5 L','bouteille','Boissons',6),
('sprite-canette','Sprite canette','pièce','Boissons',5),
('coca-canette','Coca canette','pièce','Boissons',5),
('fanta-canette','Fanta canette','pièce','Boissons',5),
('schweppes','Schweppes','pièce','Boissons',5),
('nectar-de-bissap','Nectar de bissap','pièce','Boissons',5),
('youki-tonic','Youki Tonic','pièce','Boissons',5),
('vico-milk-drink','Vico Milk Drink','pièce','Boissons',5),
('brafaso','Brafaso','bouteille','Boissons',6),
('libs','Libs','bouteille','Boissons',6),
('chill','Chill','bouteille','Boissons',6),
('heineken','Heineken','bouteille','Boissons',6),
('desperado','Desperado','bouteille','Boissons',6),
('beaufort-65-cl','Beaufort 65 cl','bouteille','Boissons',6),
('beaufort-50-cl','Beaufort 50 cl','bouteille','Boissons',6),
('beaufort-33-cl','Beaufort 33 cl','bouteille','Boissons',6),
('castel-65-cl','Castel 65 cl','bouteille','Boissons',6),
('castel-50-cl','Castel 50 cl','bouteille','Boissons',6),
('castel-33-cl','Castel 33 cl','bouteille','Boissons',6),
('guinness-65-cl','Guinness 65 cl','bouteille','Boissons',6),
('guinness-33-cl','Guinness 33 cl','bouteille','Boissons',6),
('dopel','Dopel','bouteille','Boissons',6),
('brakina','Brakina','bouteille','Boissons',6),
('sobbra','Sobbra','bouteille','Boissons',6),
('brafot','Brafot','bouteille','Boissons',6),
('grand-noir-brut-nectar','Grand Noir (Brut / Nectar)','bouteille','Boissons',6),
('prosecco','Prosecco','bouteille','Boissons',6),
('cook-s-brut','Cook''s Brut','bouteille','Boissons',6),
('baron-fuente-brut','Baron Fuente Brut','bouteille','Boissons',6),
('nicolas-feuillatte-brut','Nicolas Feuillatte Brut','bouteille','Boissons',6),
('moet-chandon-imperial','Moët & Chandon Impérial','bouteille','Boissons',6),
('baileys','Baileys','bouteille','Boissons',6),
('martini-blanc-rouge','Martini blanc / rouge','bouteille','Boissons',6),
('ricard','Ricard','bouteille','Boissons',6),
('vodka','Vodka','bouteille','Boissons',6),
('grant-s-triple-wood','Grant''s Triple Wood','bouteille','Boissons',6),
('red-label','Red Label','bouteille','Boissons',6),
('jack-daniel-s','Jack Daniel''s','bouteille','Boissons',6),
('black-label','Black Label','bouteille','Boissons',6),
('double-black-label','Double Black Label','bouteille','Boissons',6),
('hennessy-vsop','Hennessy VSOP','bouteille','Boissons',6),
('hennessy-cognac','Hennessy Cognac','bouteille','Boissons',6),
('baron-romeo-moelleux','Baron Romeo (moelleux)','bouteille','Boissons',6),
('bermissac','Bermissac','bouteille','Boissons',6),
('roche-mazet-merlot','Roche Mazet Merlot','bouteille','Boissons',6),
('grand-sud-merlot','Grand Sud Merlot','bouteille','Boissons',6),
('jp-chenet-cabernet-syrah','JP Chenet Cabernet Syrah','bouteille','Boissons',6),
('jp-chenet-merlot','JP Chenet Merlot','bouteille','Boissons',6),
('jp-chenet-reserve-merlot','JP Chenet Réserve Merlot','bouteille','Boissons',6),
('baron-d-arignac-moelleux','Baron d’Arignac (moelleux)','bouteille','Boissons',6),
('chateau-rousseau-bordeaux','Château Rousseau Bordeaux','bouteille','Boissons',6),
('baron-vincent','Baron Vincent','bouteille','Boissons',6),
('caillonnade-cabernet-sauvignon','Caillonnade Cabernet Sauvignon','bouteille','Boissons',6),
('maison-castel-chardonnay','Maison Castel Chardonnay','bouteille','Boissons',6),
('maison-castel-bordeaux','Maison Castel Bordeaux','bouteille','Boissons',6),
('maison-castel-cabernet-sauvignon','Maison Castel Cabernet Sauvignon','bouteille','Boissons',6),
('maison-castel-merlot','Maison Castel Merlot','bouteille','Boissons',6),
('maison-castel-grenache','Maison Castel Grenache','bouteille','Boissons',6),
('baron-de-linsudeau-moelleux','Baron de Linsudeau (moelleux)','bouteille','Boissons',6),
('baron-de-rothberg-brut','Baron de Rothberg (brut)','bouteille','Boissons',6),
('muscador-cepage-muscat','Muscador Cépage Muscat','bouteille','Boissons',6),
('baron-d-arignac-brut','Baron d’Arignac (brut)','bouteille','Boissons',6),
('perle-de-vigne-brut','Perle de Vigne (brut)','bouteille','Boissons',6),
('perle-de-vigne-rose','Perle de Vigne Rosé','bouteille','Boissons',6),
('grand-merlot','Grand Merlot','bouteille','Boissons',6),
('calvet-reserve','Calvet Réserve','bouteille','Boissons',6),
('maison-castel-cabernet-sauvignon-blanc','Maison Castel Cabernet Sauvignon (blanc)','bouteille','Boissons',6),
('maison-castel-merlot-blanc','Maison Castel Merlot (blanc)','bouteille','Boissons',6),
('domaine-de-la-baume','Domaine de la Baume','bouteille','Boissons',6),
('chemin-des-papes-cotes-du-rhone','Chemin des Papes Côtes du Rhône','bouteille','Boissons',6),
('poulet-entier','Poulet entier','pièce','Cuisine',5),
('pintade','Pintade','pièce','Cuisine',5),
('lapin','Lapin','pièce','Cuisine',5),
('carpe','Carpe','pièce','Cuisine',5),
('pain-hamburger','Pain hamburger','pièce','Cuisine',5),
('pain-chawarma','Pain chawarma','pièce','Cuisine',5),
('mini-pain-chawarma','Mini pain chawarma','pièce','Cuisine',5),
('pate-a-pizza','Pâte à pizza','pièce','Cuisine',5),
('mini-pate-a-pizza','Mini pâte à pizza','pièce','Cuisine',5),
('ufs','Œufs','pièce','Cuisine',5),
('pain-de-boulangerie','Pain de boulangerie','pièce','Cuisine',5),
('riz','Riz','kg','Cuisine',5),
('spaghetti','Spaghetti','kg','Cuisine',5),
('attieke','Attiéké','kg','Cuisine',5),
('couscous','Couscous','kg','Cuisine',5),
('pommes-de-terre','Pommes de terre','kg','Cuisine',5),
('banane-plantain','Banane plantain','kg','Cuisine',5),
('filet-de-b-uf','Filet de bœuf','kg','Cuisine',5),
('viande-hachee','Viande hachée','kg','Cuisine',5),
('mouton','Mouton','kg','Cuisine',5),
('agneau','Agneau','kg','Cuisine',5),
('capitaine','Capitaine','kg','Cuisine',5),
('blanc-de-poulet','Blanc de poulet','kg','Cuisine',5),
('gesiers','Gésiers','kg','Cuisine',5),
('fromage','Fromage','kg','Cuisine',5),
('tomates','Tomates','kg','Cuisine',5),
('oignons','Oignons','kg','Cuisine',5),
('huile','Huile','litre','Cuisine',5),
('brochettes-de-poulet','Brochettes de poulet','pièce','Cuisine',5),
('brochettes-de-gesiers','Brochettes de gésiers','pièce','Cuisine',5),
('brochettes-de-capitaine','Brochettes de capitaine','pièce','Cuisine',5),
('brochettes-de-filet-de-b-uf','Brochettes de filet de bœuf','pièce','Cuisine',5),
('brochettes-de-saucisse-de-poulet','Brochettes de saucisse de poulet','pièce','Cuisine',5),
('brochettes-de-saucisse-de-b-uf','Brochettes de saucisse de bœuf','pièce','Cuisine',5);

-- Carte
insert into menu(id,data) values
('jus-naturels-jus-gingembre','{"o":0,"nom":"Jus Gingembre","cat":"Jus naturels","r":"Boissons","v":[{"n":"","p":1500,"c":{"jus-gingembre":1}}]}'),
('jus-naturels-jus-bissap','{"o":1,"nom":"Jus Bissap","cat":"Jus naturels","r":"Boissons","v":[{"n":"","p":1500,"c":{"jus-bissap":1}}]}'),
('jus-naturels-jus-tedo','{"o":2,"nom":"Jus Tédo","cat":"Jus naturels","r":"Boissons","v":[{"n":"","p":2000,"c":{"jus-tedo":1}}]}'),
('jus-naturels-jus-tamarin','{"o":3,"nom":"Jus Tamarin","cat":"Jus naturels","r":"Boissons","v":[{"n":"","p":1500,"c":{"jus-tamarin":1}}]}'),
('sodas-eau-fanta','{"o":4,"nom":"Fanta","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":800,"c":{"fanta":1}}]}'),
('sodas-eau-coca-cola','{"o":5,"nom":"Coca-Cola","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":800,"c":{"coca-cola":1}}]}'),
('sodas-eau-xxl','{"o":6,"nom":"XXL","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":800,"c":{"xxl":1}}]}'),
('sodas-eau-malta','{"o":7,"nom":"Malta","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":1000,"c":{"malta":1}}]}'),
('sodas-eau-dafani','{"o":8,"nom":"Dafani","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":2000,"c":{"dafani":1}}]}'),
('sodas-eau-bravo','{"o":9,"nom":"Bravo","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":2500,"c":{"bravo":1}}]}'),
('sodas-eau-eau-minerale-0-5-l','{"o":10,"nom":"Eau minérale 0,5 L","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":500,"c":{"eau-minerale-0-5-l":1}}]}'),
('sodas-eau-eau-minerale-1-5-l','{"o":11,"nom":"Eau minérale 1,5 L","cat":"Sodas & eau","r":"Boissons","v":[{"n":"","p":1000,"c":{"eau-minerale-1-5-l":1}}]}'),
('canettes-sprite-canette','{"o":12,"nom":"Sprite canette","cat":"Canettes","r":"Boissons","v":[{"n":"","p":700,"c":{"sprite-canette":1}}]}'),
('canettes-coca-canette','{"o":13,"nom":"Coca canette","cat":"Canettes","r":"Boissons","v":[{"n":"","p":700,"c":{"coca-canette":1}}]}'),
('canettes-fanta-canette','{"o":14,"nom":"Fanta canette","cat":"Canettes","r":"Boissons","v":[{"n":"","p":700,"c":{"fanta-canette":1}}]}'),
('canettes-schweppes','{"o":15,"nom":"Schweppes","cat":"Canettes","r":"Boissons","v":[{"n":"","p":700,"c":{"schweppes":1}}]}'),
('canettes-nectar-de-bissap','{"o":16,"nom":"Nectar de bissap","cat":"Canettes","r":"Boissons","v":[{"n":"","p":800,"c":{"nectar-de-bissap":1}}]}'),
('canettes-youki-tonic','{"o":17,"nom":"Youki Tonic","cat":"Canettes","r":"Boissons","v":[{"n":"","p":600,"c":{"youki-tonic":1}}]}'),
('canettes-vico-milk-drink','{"o":18,"nom":"Vico Milk Drink","cat":"Canettes","r":"Boissons","v":[{"n":"","p":500,"c":{"vico-milk-drink":1}}]}'),
('bieres-autres-brafaso','{"o":19,"nom":"Brafaso","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"brafaso":1}}]}'),
('bieres-autres-libs','{"o":20,"nom":"Libs","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"libs":1}}]}'),
('bieres-autres-chill','{"o":21,"nom":"Chill","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"chill":1}}]}'),
('bieres-autres-heineken','{"o":22,"nom":"Heineken","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1500,"c":{"heineken":1}}]}'),
('bieres-autres-desperado','{"o":23,"nom":"Desperado","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1500,"c":{"desperado":1}}]}'),
('bieres-autres-beaufort-65-cl','{"o":24,"nom":"Beaufort 65 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1300,"c":{"beaufort-65-cl":1}}]}'),
('bieres-autres-beaufort-50-cl','{"o":25,"nom":"Beaufort 50 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1000,"c":{"beaufort-50-cl":1}}]}'),
('bieres-autres-beaufort-33-cl','{"o":26,"nom":"Beaufort 33 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"beaufort-33-cl":1}}]}'),
('bieres-autres-castel-65-cl','{"o":27,"nom":"Castel 65 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1300,"c":{"castel-65-cl":1}}]}'),
('bieres-autres-castel-50-cl','{"o":28,"nom":"Castel 50 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1000,"c":{"castel-50-cl":1}}]}'),
('bieres-autres-castel-33-cl','{"o":29,"nom":"Castel 33 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"castel-33-cl":1}}]}'),
('bieres-autres-guinness-65-cl','{"o":30,"nom":"Guinness 65 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1600,"c":{"guinness-65-cl":1}}]}'),
('bieres-autres-guinness-33-cl','{"o":31,"nom":"Guinness 33 cl","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1000,"c":{"guinness-33-cl":1}}]}'),
('bieres-autres-dopel','{"o":32,"nom":"Dopel","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"dopel":1}}]}'),
('bieres-autres-brakina','{"o":33,"nom":"Brakina","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"brakina":1}}]}'),
('bieres-autres-sobbra','{"o":34,"nom":"Sobbra","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":800,"c":{"sobbra":1}}]}'),
('bieres-autres-brafot','{"o":35,"nom":"Brafot","cat":"Bières & autres","r":"Boissons","v":[{"n":"","p":1300,"c":{"brafot":1}}]}'),
('champagnes-grand-noir-brut-nectar','{"o":36,"nom":"Grand Noir (Brut / Nectar)","cat":"Champagnes","r":"Boissons","v":[{"n":"","p":15000,"c":{"grand-noir-brut-nectar":1}}]}'),
('champagnes-prosecco','{"o":37,"nom":"Prosecco","cat":"Champagnes","r":"Boissons","v":[{"n":"","p":15000,"c":{"prosecco":1}}]}'),
('champagnes-cook-s-brut','{"o":38,"nom":"Cook''s Brut","cat":"Champagnes","r":"Boissons","v":[{"n":"","p":20000,"c":{"cook-s-brut":1}}]}'),
('champagnes-baron-fuente-brut','{"o":39,"nom":"Baron Fuente Brut","cat":"Champagnes","r":"Boissons","v":[{"n":"","p":25000,"c":{"baron-fuente-brut":1}}]}'),
('champagnes-nicolas-feuillatte-brut','{"o":40,"nom":"Nicolas Feuillatte Brut","cat":"Champagnes","r":"Boissons","v":[{"n":"","p":30000,"c":{"nicolas-feuillatte-brut":1}}]}'),
('champagnes-moet-chandon-imperial','{"o":41,"nom":"Moët & Chandon Impérial","cat":"Champagnes","r":"Boissons","v":[{"n":"","p":42500,"c":{"moet-chandon-imperial":1}}]}'),
('aperitifs-spiritueux-baileys','{"o":42,"nom":"Baileys","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":3000,"c":{"baileys":0.07142857142857142}},{"n":"Bouteille","p":15000,"c":{"baileys":1}},{"n":"Bouteille à 20 000","p":20000,"c":{"baileys":1}}]}'),
('aperitifs-spiritueux-martini-blanc-rouge','{"o":43,"nom":"Martini blanc / rouge","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":1000,"c":{"martini-blanc-rouge":0.07142857142857142}},{"n":"Bouteille","p":15000,"c":{"martini-blanc-rouge":1}}]}'),
('aperitifs-spiritueux-ricard','{"o":44,"nom":"Ricard","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":1000,"c":{"ricard":0.07142857142857142}},{"n":"Bouteille","p":20000,"c":{"ricard":1}}]}'),
('aperitifs-spiritueux-vodka','{"o":45,"nom":"Vodka","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":500,"c":{"vodka":0.07142857142857142}},{"n":"Bouteille","p":8000,"c":{"vodka":1}}]}'),
('aperitifs-spiritueux-grant-s-triple-wood','{"o":46,"nom":"Grant''s Triple Wood","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":1000,"c":{"grant-s-triple-wood":0.07142857142857142}},{"n":"Bouteille","p":15000,"c":{"grant-s-triple-wood":1}}]}'),
('aperitifs-spiritueux-red-label','{"o":47,"nom":"Red Label","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":1000,"c":{"red-label":0.07142857142857142}},{"n":"Bouteille","p":15000,"c":{"red-label":1}}]}'),
('aperitifs-spiritueux-jack-daniel-s','{"o":48,"nom":"Jack Daniel''s","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":1500,"c":{"jack-daniel-s":0.07142857142857142}},{"n":"Bouteille","p":22500,"c":{"jack-daniel-s":1}}]}'),
('aperitifs-spiritueux-black-label','{"o":49,"nom":"Black Label","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Verre","p":2000,"c":{"black-label":0.07142857142857142}},{"n":"Bouteille","p":25000,"c":{"black-label":1}}]}'),
('aperitifs-spiritueux-double-black-label','{"o":50,"nom":"Double Black Label","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Bouteille","p":35000,"c":{"double-black-label":1}}]}'),
('aperitifs-spiritueux-hennessy-vsop','{"o":51,"nom":"Hennessy VSOP","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Bouteille","p":30000,"c":{"hennessy-vsop":1}}]}'),
('aperitifs-spiritueux-hennessy-cognac','{"o":52,"nom":"Hennessy Cognac","cat":"Apéritifs & spiritueux","r":"Boissons","v":[{"n":"Bouteille","p":40000,"c":{"hennessy-cognac":1}}]}'),
('vins-rouges-baron-romeo-moelleux','{"o":53,"nom":"Baron Romeo (moelleux)","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":6000,"c":{"baron-romeo-moelleux":1}}]}'),
('vins-rouges-bermissac','{"o":54,"nom":"Bermissac","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":6000,"c":{"bermissac":1}}]}'),
('vins-rouges-roche-mazet-merlot','{"o":55,"nom":"Roche Mazet Merlot","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":6000,"c":{"roche-mazet-merlot":1}}]}'),
('vins-rouges-grand-sud-merlot','{"o":56,"nom":"Grand Sud Merlot","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"grand-sud-merlot":1}}]}'),
('vins-rouges-jp-chenet-cabernet-syrah','{"o":57,"nom":"JP Chenet Cabernet Syrah","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"jp-chenet-cabernet-syrah":1}}]}'),
('vins-rouges-jp-chenet-merlot','{"o":58,"nom":"JP Chenet Merlot","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"jp-chenet-merlot":1}}]}'),
('vins-rouges-jp-chenet-reserve-merlot','{"o":59,"nom":"JP Chenet Réserve Merlot","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"jp-chenet-reserve-merlot":1}}]}'),
('vins-rouges-baron-d-arignac-moelleux','{"o":60,"nom":"Baron d’Arignac (moelleux)","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"baron-d-arignac-moelleux":1}}]}'),
('vins-rouges-chateau-rousseau-bordeaux','{"o":61,"nom":"Château Rousseau Bordeaux","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"chateau-rousseau-bordeaux":1}}]}'),
('vins-rouges-baron-vincent','{"o":62,"nom":"Baron Vincent","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"baron-vincent":1}}]}'),
('vins-rouges-caillonnade-cabernet-sauvignon','{"o":63,"nom":"Caillonnade Cabernet Sauvignon","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":8000,"c":{"caillonnade-cabernet-sauvignon":1}}]}'),
('vins-rouges-maison-castel-chardonnay','{"o":64,"nom":"Maison Castel Chardonnay","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":15000,"c":{"maison-castel-chardonnay":1}}]}'),
('vins-rouges-maison-castel-bordeaux','{"o":65,"nom":"Maison Castel Bordeaux","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":15000,"c":{"maison-castel-bordeaux":1}}]}'),
('vins-rouges-maison-castel-cabernet-sauvignon','{"o":66,"nom":"Maison Castel Cabernet Sauvignon","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":15000,"c":{"maison-castel-cabernet-sauvignon":1}}]}'),
('vins-rouges-maison-castel-merlot','{"o":67,"nom":"Maison Castel Merlot","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":15000,"c":{"maison-castel-merlot":1}}]}'),
('vins-rouges-maison-castel-grenache','{"o":68,"nom":"Maison Castel Grenache","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":15000,"c":{"maison-castel-grenache":1}}]}'),
('vins-rouges-verre-de-vin-rouge-baron-d-arignac','{"o":69,"nom":"Verre de vin rouge (Baron d’Arignac)","cat":"Vins rouges","r":"Boissons","v":[{"n":"","p":2000,"c":{"baron-d-arignac-moelleux":0.16666666666666666}}]}'),
('vins-blancs-verre-de-vin-blanc','{"o":70,"nom":"Verre de vin blanc","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":2000,"c":{}}]}'),
('vins-blancs-baron-de-linsudeau-moelleux','{"o":71,"nom":"Baron de Linsudeau (moelleux)","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":6000,"c":{"baron-de-linsudeau-moelleux":1}}]}'),
('vins-blancs-baron-de-rothberg-brut','{"o":72,"nom":"Baron de Rothberg (brut)","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":6000,"c":{"baron-de-rothberg-brut":1}}]}'),
('vins-blancs-muscador-cepage-muscat','{"o":73,"nom":"Muscador Cépage Muscat","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":6000,"c":{"muscador-cepage-muscat":1}}]}'),
('vins-blancs-baron-d-arignac-brut','{"o":74,"nom":"Baron d’Arignac (brut)","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":8000,"c":{"baron-d-arignac-brut":1}}]}'),
('vins-blancs-perle-de-vigne-brut','{"o":75,"nom":"Perle de Vigne (brut)","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":8000,"c":{"perle-de-vigne-brut":1}}]}'),
('vins-blancs-perle-de-vigne-rose','{"o":76,"nom":"Perle de Vigne Rosé","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":8000,"c":{"perle-de-vigne-rose":1}}]}'),
('vins-blancs-grand-merlot','{"o":77,"nom":"Grand Merlot","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":8000,"c":{"grand-merlot":1}}]}'),
('vins-blancs-calvet-reserve','{"o":78,"nom":"Calvet Réserve","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":12500,"c":{"calvet-reserve":1}}]}'),
('vins-blancs-maison-castel-cabernet-sauvignon','{"o":79,"nom":"Maison Castel Cabernet Sauvignon","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":15000,"c":{"maison-castel-cabernet-sauvignon-blanc":1}}]}'),
('vins-blancs-maison-castel-merlot','{"o":80,"nom":"Maison Castel Merlot","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":15000,"c":{"maison-castel-merlot-blanc":1}}]}'),
('vins-blancs-domaine-de-la-baume','{"o":81,"nom":"Domaine de la Baume","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":17500,"c":{"domaine-de-la-baume":1}}]}'),
('vins-blancs-chemin-des-papes-cotes-du-rhone','{"o":82,"nom":"Chemin des Papes Côtes du Rhône","cat":"Vins blancs","r":"Boissons","v":[{"n":"","p":17500,"c":{"chemin-des-papes-cotes-du-rhone":1}}]}'),
('salades-grande-salade-verte','{"o":83,"nom":"Grande salade verte","cat":"Salades","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('salades-salade-composee','{"o":84,"nom":"Salade composée","cat":"Salades","r":"Cuisine","v":[{"n":"","p":2500,"c":{}}]}'),
('salades-salade-kettle','{"o":85,"nom":"Salade Kettle","cat":"Salades","r":"Cuisine","v":[{"n":"","p":4000,"c":{}}]}'),
('salades-salade-combo-b-uf-poulet-ou-gesier','{"o":86,"nom":"Salade Combo (bœuf, poulet ou gésier)","cat":"Salades","r":"Cuisine","v":[{"n":"","p":4000,"c":{}}]}'),
('salades-salade-nicoise','{"o":87,"nom":"Salade Niçoise","cat":"Salades","r":"Cuisine","v":[{"n":"","p":4000,"c":{}}]}'),
('salades-salade-combo-poulet','{"o":88,"nom":"Salade Combo poulet","cat":"Salades","r":"Cuisine","v":[{"n":"½ poulet","p":5000,"c":{"poulet-entier":0.5}},{"n":"Poulet entier","p":8000,"c":{"poulet-entier":1}}]}'),
('accompagnements-frites','{"o":89,"nom":"Frites","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-alloco','{"o":90,"nom":"Alloco","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-spaghetti-blanc','{"o":91,"nom":"Spaghetti blanc","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-petite-salade-cesar','{"o":92,"nom":"Petite salade César","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-riz-blanc','{"o":93,"nom":"Riz blanc","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-attieke','{"o":94,"nom":"Attiéké","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-couscous','{"o":95,"nom":"Couscous","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-salade-du-jardin','{"o":96,"nom":"Salade du jardin","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('accompagnements-pain-de-boulangerie','{"o":97,"nom":"Pain de boulangerie","cat":"Accompagnements","r":"Cuisine","v":[{"n":"","p":500,"c":{"pain-de-boulangerie":1}}]}'),
('fritures-capitaine-frit','{"o":98,"nom":"Capitaine frit","cat":"Fritures","r":"Cuisine","v":[{"n":"","p":10000,"c":{}}]}'),
('fritures-poulet-dg','{"o":99,"nom":"Poulet DG","cat":"Fritures","r":"Cuisine","v":[{"n":"","p":7000,"c":{}}]}'),
('fritures-ailes-de-poulet-frites','{"o":100,"nom":"Ailes de poulet frites","cat":"Fritures","r":"Cuisine","v":[{"n":"","p":2500,"c":{}}]}'),
('fritures-combo-ailes-de-poulet-frites','{"o":101,"nom":"Combo ailes de poulet frites","cat":"Fritures","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('fritures-combo-cuisse-de-poulet-frite','{"o":102,"nom":"Combo cuisse de poulet frite","cat":"Fritures","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('fritures-mouton-frit','{"o":103,"nom":"Mouton frit","cat":"Fritures","r":"Cuisine","v":[{"n":"","p":10000,"c":{}}]}'),
('fritures-poulet-frit','{"o":104,"nom":"Poulet frit","cat":"Fritures","r":"Cuisine","v":[{"n":"½","p":3500,"c":{"poulet-entier":0.5}},{"n":"Entier","p":6000,"c":{"poulet-entier":1}}]}'),
('fritures-cuisse-de-poulet-frite','{"o":105,"nom":"Cuisse de poulet frite","cat":"Fritures","r":"Cuisine","v":[{"n":"3 000","p":3000,"c":{}},{"n":"7 000","p":7000,"c":{}}]}'),
('panes-poulet-pane','{"o":106,"nom":"Poulet pané","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('panes-combo-poulet-pane','{"o":107,"nom":"Combo poulet pané","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('panes-capitaine-pane','{"o":108,"nom":"Capitaine pané","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('panes-combo-capitaine-pane','{"o":109,"nom":"Combo capitaine pané","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('panes-aile-de-poulet-panee','{"o":110,"nom":"Aile de poulet panée","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('panes-cuisse-de-poulet-panee','{"o":111,"nom":"Cuisse de poulet panée","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('panes-combo-cuisse-panee','{"o":112,"nom":"Combo cuisse panée","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('panes-combo-aile-panee','{"o":113,"nom":"Combo aile panée","cat":"Panés","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('brochettes-brochette-de-poulet','{"o":114,"nom":"Brochette de poulet","cat":"Brochettes","r":"Cuisine","v":[{"n":"","p":1000,"c":{"brochettes-de-poulet":1}}]}'),
('brochettes-brochette-de-gesiers','{"o":115,"nom":"Brochette de gésiers","cat":"Brochettes","r":"Cuisine","v":[{"n":"","p":1000,"c":{"brochettes-de-gesiers":1}}]}'),
('brochettes-brochette-de-capitaine','{"o":116,"nom":"Brochette de capitaine","cat":"Brochettes","r":"Cuisine","v":[{"n":"","p":1000,"c":{"brochettes-de-capitaine":1}}]}'),
('brochettes-brochette-de-filet-de-b-uf','{"o":117,"nom":"Brochette de filet de bœuf","cat":"Brochettes","r":"Cuisine","v":[{"n":"","p":1000,"c":{"brochettes-de-filet-de-b-uf":1}}]}'),
('brochettes-brochette-de-saucisse-de-poulet','{"o":118,"nom":"Brochette de saucisse de poulet","cat":"Brochettes","r":"Cuisine","v":[{"n":"","p":1000,"c":{"brochettes-de-saucisse-de-poulet":1}}]}'),
('brochettes-brochette-de-saucisse-de-b-uf','{"o":119,"nom":"Brochette de saucisse de bœuf","cat":"Brochettes","r":"Cuisine","v":[{"n":"","p":1000,"c":{"brochettes-de-saucisse-de-b-uf":1}}]}'),
('brochettes-brochette-de-poulet-carte-grillades','{"o":120,"nom":"Brochette de poulet (carte grillades)","cat":"Brochettes","r":"Cuisine","v":[{"n":"","p":1500,"c":{"brochettes-de-poulet":1}}]}'),
('grillades-poulet-braise','{"o":121,"nom":"Poulet braisé","cat":"Grillades","r":"Cuisine","v":[{"n":"½","p":3500,"c":{"poulet-entier":0.5}},{"n":"Entier","p":6000,"c":{"poulet-entier":1}}]}'),
('grillades-poulet-braise-a-l-ivoirienne','{"o":122,"nom":"Poulet braisé à l’ivoirienne","cat":"Grillades","r":"Cuisine","v":[{"n":"½","p":3500,"c":{"poulet-entier":0.5}},{"n":"Entier","p":6000,"c":{"poulet-entier":1}}]}'),
('grillades-poulet-grille','{"o":123,"nom":"Poulet grillé","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":6000,"c":{"poulet-entier":1}}]}'),
('grillades-poulet-a-l-ail','{"o":124,"nom":"Poulet à l’ail","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":6000,"c":{"poulet-entier":1}}]}'),
('grillades-poulet-a-la-chasse','{"o":125,"nom":"Poulet à la chasse","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":6000,"c":{"poulet-entier":1}}]}'),
('grillades-poisson-braise','{"o":126,"nom":"Poisson braisé","cat":"Grillades","r":"Cuisine","v":[{"n":"5 000","p":5000,"c":{}},{"n":"7 000","p":7000,"c":{}}]}'),
('grillades-carpe-braisee-a-l-ivoirienne','{"o":127,"nom":"Carpe braisée à l’ivoirienne","cat":"Grillades","r":"Cuisine","v":[{"n":"3 000","p":3000,"c":{"carpe":1}},{"n":"7 000","p":7000,"c":{"carpe":1}}]}'),
('grillades-lapin-braise','{"o":128,"nom":"Lapin braisé","cat":"Grillades","r":"Cuisine","v":[{"n":"5 000","p":5000,"c":{"lapin":0.5}},{"n":"9 000","p":9000,"c":{"lapin":1}}]}'),
('grillades-pintade-braisee','{"o":129,"nom":"Pintade braisée","cat":"Grillades","r":"Cuisine","v":[{"n":"5 000","p":5000,"c":{"pintade":0.5}},{"n":"9 000","p":9000,"c":{"pintade":1}}]}'),
('grillades-capitaine-braise-a-l-ivoirienne','{"o":130,"nom":"Capitaine braisé à l’ivoirienne","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":9000,"c":{}}]}'),
('grillades-mouton-braise','{"o":131,"nom":"Mouton braisé","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":6000,"c":{}}]}'),
('grillades-mouton-grille','{"o":132,"nom":"Mouton grillé","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":6000,"c":{}}]}'),
('grillades-steak-a-la-creme','{"o":133,"nom":"Steak à la crème","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":8000,"c":{}}]}'),
('grillades-gesiers-a-la-chasse','{"o":134,"nom":"Gésiers à la chasse","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":2000,"c":{}}]}'),
('grillades-cotelettes-d-agneau-grillees','{"o":135,"nom":"Côtelettes d’agneau grillées","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":7500,"c":{}}]}'),
('grillades-souris-d-agneau-grillee','{"o":136,"nom":"Souris d’agneau grillée","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":10000,"c":{}}]}'),
('grillades-gigot-d-agneau-grille','{"o":137,"nom":"Gigot d’agneau grillé","cat":"Grillades","r":"Cuisine","v":[{"n":"","p":15000,"c":{}}]}'),
('planches-planche-de-poisson','{"o":138,"nom":"Planche de poisson","cat":"Planches","r":"Cuisine","v":[{"n":"","p":17500,"c":{}}]}'),
('planches-planche-de-poule','{"o":139,"nom":"Planche de poule","cat":"Planches","r":"Cuisine","v":[{"n":"","p":17000,"c":{}}]}'),
('planches-planche-de-b-uf','{"o":140,"nom":"Planche de bœuf","cat":"Planches","r":"Cuisine","v":[{"n":"","p":12500,"c":{}}]}'),
('planches-planche-cotelettes-d-agneau','{"o":141,"nom":"Planche côtelettes d’agneau","cat":"Planches","r":"Cuisine","v":[{"n":"","p":18000,"c":{}}]}'),
('planches-planche-gigot-d-agneau','{"o":142,"nom":"Planche gigot d’agneau","cat":"Planches","r":"Cuisine","v":[{"n":"","p":24500,"c":{}}]}'),
('planches-planche-souris-d-agneau','{"o":143,"nom":"Planche souris d’agneau","cat":"Planches","r":"Cuisine","v":[{"n":"","p":21000,"c":{}}]}'),
('supplements-creme-fraiche','{"o":144,"nom":"Crème fraîche","cat":"Suppléments","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('supplements-jambon-de-b-uf','{"o":145,"nom":"Jambon de bœuf","cat":"Suppléments","r":"Cuisine","v":[{"n":"","p":500,"c":{}}]}'),
('supplements-viande-hachee','{"o":146,"nom":"Viande hachée","cat":"Suppléments","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('supplements-champignons-de-paris','{"o":147,"nom":"Champignons de Paris","cat":"Suppléments","r":"Cuisine","v":[{"n":"","p":500,"c":{}}]}'),
('supplements-fromage','{"o":148,"nom":"Fromage","cat":"Suppléments","r":"Cuisine","v":[{"n":"","p":1000,"c":{}}]}'),
('supplements-2-ufs','{"o":149,"nom":"2 œufs","cat":"Suppléments","r":"Cuisine","v":[{"n":"","p":500,"c":{"ufs":2}}]}'),
('pizzas-pizza-margherita','{"o":150,"nom":"Pizza Margherita","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":5000,"c":{"pate-a-pizza":1}}]}'),
('pizzas-pizza-parisienne','{"o":151,"nom":"Pizza Parisienne","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":5500,"c":{"pate-a-pizza":1}}]}'),
('pizzas-pizza-au-jambon','{"o":152,"nom":"Pizza au jambon","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":6000,"c":{"pate-a-pizza":1}}]}'),
('pizzas-pizza-bolognaise','{"o":153,"nom":"Pizza Bolognaise","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":6500,"c":{"pate-a-pizza":1}}]}'),
('pizzas-pizza-4-saisons','{"o":154,"nom":"Pizza 4 saisons","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":7500,"c":{"pate-a-pizza":1}}]}'),
('pizzas-mini-margherita','{"o":155,"nom":"Mini Margherita","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":3000,"c":{"mini-pate-a-pizza":1}}]}'),
('pizzas-mini-parisienne','{"o":156,"nom":"Mini Parisienne","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":3000,"c":{"mini-pate-a-pizza":1}}]}'),
('pizzas-mini-jambon','{"o":157,"nom":"Mini jambon","cat":"Pizzas","r":"Cuisine","v":[{"n":"","p":3000,"c":{"mini-pate-a-pizza":1}}]}'),
('burgers-american-classic-burger','{"o":158,"nom":"American Classic Burger","cat":"Burgers","r":"Cuisine","v":[{"n":"","p":2000,"c":{"pain-hamburger":1}}]}'),
('burgers-cheese-american-classic-burger','{"o":159,"nom":"Cheese American Classic Burger","cat":"Burgers","r":"Cuisine","v":[{"n":"","p":2500,"c":{"pain-hamburger":1}}]}'),
('burgers-chicken-burger','{"o":160,"nom":"Chicken Burger","cat":"Burgers","r":"Cuisine","v":[{"n":"","p":3000,"c":{"pain-hamburger":1}}]}'),
('burgers-cheese-chicken-burger','{"o":161,"nom":"Cheese Chicken Burger","cat":"Burgers","r":"Cuisine","v":[{"n":"","p":3500,"c":{"pain-hamburger":1}}]}'),
('chawarmas-steak-chawarma','{"o":162,"nom":"Steak chawarma","cat":"Chawarmas","r":"Cuisine","v":[{"n":"","p":2000,"c":{"pain-chawarma":1}}]}'),
('chawarmas-cheese-steak-chawarma','{"o":163,"nom":"Cheese steak chawarma","cat":"Chawarmas","r":"Cuisine","v":[{"n":"","p":2500,"c":{"pain-chawarma":1}}]}'),
('chawarmas-chicken-chawarma','{"o":164,"nom":"Chicken chawarma","cat":"Chawarmas","r":"Cuisine","v":[{"n":"","p":2500,"c":{"pain-chawarma":1}}]}'),
('chawarmas-cheese-chicken-chawarma','{"o":165,"nom":"Cheese chicken chawarma","cat":"Chawarmas","r":"Cuisine","v":[{"n":"","p":3000,"c":{"pain-chawarma":1}}]}'),
('chawarmas-mini-chawarma-b-uf-poulet','{"o":166,"nom":"Mini chawarma bœuf/poulet","cat":"Chawarmas","r":"Cuisine","v":[{"n":"","p":3000,"c":{"mini-pain-chawarma":1}}]}'),
('chawarmas-mini-steak-chawarma','{"o":167,"nom":"Mini steak chawarma","cat":"Chawarmas","r":"Cuisine","v":[{"n":"","p":1500,"c":{"mini-pain-chawarma":1}}]}'),
('chawarmas-mini-chicken-chawarma','{"o":168,"nom":"Mini chicken chawarma","cat":"Chawarmas","r":"Cuisine","v":[{"n":"","p":1500,"c":{"mini-pain-chawarma":1}}]}'),
('combos-combo-pizza','{"o":169,"nom":"Combo pizza","cat":"Combos","r":"Cuisine","v":[{"n":"","p":4000,"c":{"mini-pate-a-pizza":1}}],"choix":{"t":"Sucrerie au choix","o":["fanta","coca-cola","sprite-canette","coca-canette","fanta-canette","youki-tonic"]}}'),
('combos-combo-hamburger','{"o":170,"nom":"Combo hamburger","cat":"Combos","r":"Cuisine","v":[{"n":"","p":3000,"c":{"pain-hamburger":1}}],"choix":{"t":"Sucrerie au choix","o":["fanta","coca-cola","sprite-canette","coca-canette","fanta-canette","youki-tonic"]}}'),
('combos-combo-chawarma','{"o":171,"nom":"Combo chawarma","cat":"Combos","r":"Cuisine","v":[{"n":"","p":2500,"c":{"mini-pain-chawarma":1}}],"choix":{"t":"Sucrerie au choix","o":["fanta","coca-cola","sprite-canette","coca-canette","fanta-canette","youki-tonic"]}}'),
('combos-combo-pane','{"o":172,"nom":"Combo pané","cat":"Combos","r":"Cuisine","v":[{"n":"","p":4000,"c":{}}],"choix":{"t":"Sucrerie au choix","o":["fanta","coca-cola","sprite-canette","coca-canette","fanta-canette","youki-tonic"]}}'),
('combos-combo-poulet-frit','{"o":173,"nom":"Combo poulet frit","cat":"Combos","r":"Cuisine","v":[{"n":"","p":4000,"c":{}}],"choix":{"t":"Sucrerie au choix","o":["fanta","coca-cola","sprite-canette","coca-canette","fanta-canette","youki-tonic"]}}'),
('combos-combo-spaghetti-menu-enfant','{"o":174,"nom":"Combo spaghetti (menu enfant)","cat":"Combos","r":"Cuisine","v":[{"n":"","p":4500,"c":{}}],"choix":{"t":"Sucrerie au choix","o":["fanta","coca-cola","sprite-canette","coca-canette","fanta-canette","youki-tonic"]}}'),
('specialites-kettle-kettle-garba','{"o":175,"nom":"Kettle Garba","cat":"Spécialités Kettle","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}],"choix":{"t":"Sucrerie ou bière au choix","o":["fanta","coca-cola","sprite-canette","coca-canette","fanta-canette","youki-tonic","brakina","beaufort-33-cl","castel-33-cl","sobbra"]}}'),
('spaghettis-spaghetti-blanc-de-poulet','{"o":176,"nom":"Spaghetti blanc de poulet","cat":"Spaghettis","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('spaghettis-spaghetti-gesiers','{"o":177,"nom":"Spaghetti gésiers","cat":"Spaghettis","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('spaghettis-spaghetti-rognon-de-b-uf','{"o":178,"nom":"Spaghetti rognon de bœuf","cat":"Spaghettis","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('spaghettis-spaghetti-b-uf','{"o":179,"nom":"Spaghetti bœuf","cat":"Spaghettis","r":"Cuisine","v":[{"n":"","p":2500,"c":{}}]}'),
('spaghettis-spaghetti-foie-de-b-uf','{"o":180,"nom":"Spaghetti foie de bœuf","cat":"Spaghettis","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('spaghettis-spaghetti-langue-de-b-uf','{"o":181,"nom":"Spaghetti langue de bœuf","cat":"Spaghettis","r":"Cuisine","v":[{"n":"","p":3500,"c":{}}]}'),
('spaghettis-spaghetti-bolognaise','{"o":182,"nom":"Spaghetti bolognaise","cat":"Spaghettis","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('spaghettis-spaghetti-poulet','{"o":183,"nom":"Spaghetti poulet","cat":"Spaghettis","r":"Cuisine","v":[{"n":"½","p":4000,"c":{"poulet-entier":0.5}},{"n":"Entier","p":6500,"c":{"poulet-entier":1}}]}'),
('spaghettis-spaghetti-soumbala-poulet','{"o":184,"nom":"Spaghetti soumbala poulet","cat":"Spaghettis","r":"Cuisine","v":[{"n":"½","p":4500,"c":{"poulet-entier":0.5}},{"n":"Entier","p":7000,"c":{"poulet-entier":1}}]}'),
('sautes-demi-saute-de-blanc-de-poulet','{"o":185,"nom":"½ sauté de blanc de poulet","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('sautes-demi-saute-de-gesiers','{"o":186,"nom":"½ sauté de gésiers","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('sautes-demi-saute-de-rognon-de-b-uf','{"o":187,"nom":"½ sauté de rognon de bœuf","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('sautes-demi-saute-de-filet-de-b-uf','{"o":188,"nom":"½ sauté de filet de bœuf","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('sautes-demi-saute-de-foie-de-b-uf','{"o":189,"nom":"½ sauté de foie de bœuf","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('sautes-saute-de-langue-de-b-uf','{"o":190,"nom":"Sauté de langue de bœuf","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('sautes-saute-de-capitaine','{"o":191,"nom":"Sauté de capitaine","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":10000,"c":{}}]}'),
('sautes-saute-de-poulet','{"o":192,"nom":"Sauté de poulet","cat":"Sautés","r":"Cuisine","v":[{"n":"½","p":3500,"c":{"poulet-entier":0.5}},{"n":"Entier","p":6000,"c":{"poulet-entier":1}}]}'),
('sautes-saute-de-poulet-au-soumbala','{"o":193,"nom":"Sauté de poulet au soumbala","cat":"Sautés","r":"Cuisine","v":[{"n":"½","p":4000,"c":{"poulet-entier":0.5}},{"n":"Entier","p":6500,"c":{"poulet-entier":1}}]}'),
('sautes-riz-soumbala-poulet','{"o":194,"nom":"Riz soumbala poulet","cat":"Sautés","r":"Cuisine","v":[{"n":"½","p":4000,"c":{"poulet-entier":0.5}},{"n":"Entier","p":7000,"c":{"poulet-entier":1}}]}'),
('sautes-riz-au-soumbala','{"o":195,"nom":"Riz au soumbala","cat":"Sautés","r":"Cuisine","v":[{"n":"","p":7000,"c":{}}]}'),
('specialites-soupe-de-capitaine','{"o":196,"nom":"Soupe de capitaine","cat":"Spécialités","r":"Cuisine","v":[{"n":"","p":10000,"c":{}}]}'),
('specialites-lapin-a-la-moutarde','{"o":197,"nom":"Lapin à la moutarde","cat":"Spécialités","r":"Cuisine","v":[{"n":"","p":12000,"c":{}}]}'),
('specialites-lapin-a-la-lyonnaise','{"o":198,"nom":"Lapin à la lyonnaise","cat":"Spécialités","r":"Cuisine","v":[{"n":"","p":10500,"c":{}}]}'),
('specialites-poulet-a-la-creme','{"o":199,"nom":"Poulet à la crème","cat":"Spécialités","r":"Cuisine","v":[{"n":"½","p":6500,"c":{"poulet-entier":0.5}},{"n":"Entier","p":9500,"c":{"poulet-entier":1}}]}'),
('specialites-poulet-a-la-biere-au-citron','{"o":200,"nom":"Poulet à la bière au citron","cat":"Spécialités","r":"Cuisine","v":[{"n":"½","p":8000,"c":{"poulet-entier":0.5}},{"n":"Entier","p":11000,"c":{"poulet-entier":1}}]}'),
('specialites-cotelettes-d-agneau-creme-a-l-ail','{"o":201,"nom":"Côtelettes d’agneau crème à l’ail","cat":"Spécialités","r":"Cuisine","v":[{"n":"","p":9000,"c":{}}]}'),
('specialites-b-uf-aux-oignons-a-la-chinoise','{"o":202,"nom":"Bœuf aux oignons à la chinoise","cat":"Spécialités","r":"Cuisine","v":[{"n":"","p":9000,"c":{}}]}'),
('specialites-steak-au-poivre-a-la-creme','{"o":203,"nom":"Steak au poivre à la crème","cat":"Spécialités","r":"Cuisine","v":[{"n":"","p":7500,"c":{}}]}'),
('specialites-b-uf-bourguignon','{"o":204,"nom":"Bœuf bourguignon","cat":"Spécialités","r":"Cuisine","v":[{"n":"","p":8000,"c":{}}]}'),
('plats-africains-riz-sauce-tomate','{"o":205,"nom":"Riz sauce tomate","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":1500,"c":{}}]}'),
('plats-africains-riz-sauce-legumes','{"o":206,"nom":"Riz sauce légumes","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":1500,"c":{}}]}'),
('plats-africains-riz-sauce-feuille','{"o":207,"nom":"Riz sauce feuille","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":1500,"c":{}}]}'),
('plats-africains-riz-sauce-claire','{"o":208,"nom":"Riz sauce claire","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":1500,"c":{}}]}'),
('plats-africains-riz-sauce-arachide','{"o":209,"nom":"Riz sauce arachide","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":1500,"c":{}}]}'),
('plats-africains-riz-gras-simple','{"o":210,"nom":"Riz gras simple","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":1500,"c":{}}]}'),
('plats-africains-riz-yassa-au-b-uf','{"o":211,"nom":"Riz Yassa au bœuf","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":4000,"c":{}}]}'),
('plats-africains-tchep-au-poisson','{"o":212,"nom":"Tchep au poisson","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":9000,"c":{}}]}'),
('plats-africains-foutou-banane-igname','{"o":213,"nom":"Foutou banane / igname","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('plats-africains-riz-yassa-poulet','{"o":214,"nom":"Riz Yassa poulet","cat":"Plats africains","r":"Cuisine","v":[{"n":"½","p":6000,"c":{"poulet-entier":0.5}},{"n":"Entier","p":9000,"c":{"poulet-entier":1}}]}'),
('plats-africains-tchep-au-poulet','{"o":215,"nom":"Tchep au poulet","cat":"Plats africains","r":"Cuisine","v":[{"n":"6 000","p":6000,"c":{}},{"n":"9 000","p":9000,"c":{}}]}'),
('plats-africains-riz-sauce-graine-aubergine-gombo','{"o":216,"nom":"Riz sauce graine / aubergine / gombo","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":0,"c":{}}]}'),
('plats-africains-placali-sauce-graine-yope','{"o":217,"nom":"Placali sauce graine / Yopé","cat":"Plats africains","r":"Cuisine","v":[{"n":"","p":0,"c":{}}]}'),
('soupes-soupe-de-jarret-boyaux','{"o":218,"nom":"Soupe de jarret (boyaux)","cat":"Soupes","r":"Cuisine","v":[{"n":"","p":2000,"c":{}}]}'),
('soupes-cabri','{"o":219,"nom":"Cabri","cat":"Soupes","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('soupes-patte-de-b-uf','{"o":220,"nom":"Patte de bœuf","cat":"Soupes","r":"Cuisine","v":[{"n":"","p":2000,"c":{}}]}'),
('soupes-queue-de-b-uf','{"o":221,"nom":"Queue de bœuf","cat":"Soupes","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('soupes-tete-de-b-uf','{"o":222,"nom":"Tête de bœuf","cat":"Soupes","r":"Cuisine","v":[{"n":"","p":3000,"c":{}}]}'),
('soupes-tete-de-cabri','{"o":223,"nom":"Tête de cabri","cat":"Soupes","r":"Cuisine","v":[{"n":"","p":2000,"c":{}}]}'),
('soupes-poisson-carpe','{"o":224,"nom":"Poisson carpe","cat":"Soupes","r":"Cuisine","v":[{"n":"5 000","p":5000,"c":{"carpe":1}},{"n":"7 000","p":7000,"c":{"carpe":1}}]}'),
('soupes-kedjenou-poulet-pintade','{"o":225,"nom":"Kedjenou poulet / pintade","cat":"Soupes","r":"Cuisine","v":[{"n":"6 000","p":6000,"c":{}},{"n":"8 000","p":8000,"c":{}}]}'),
('soupes-kedjenou-de-poisson','{"o":226,"nom":"Kedjenou de poisson","cat":"Soupes","r":"Cuisine","v":[{"n":"7 000","p":7000,"c":{}},{"n":"8 000","p":8000,"c":{}}]}');
