-- KettleHouse, mise à jour 3 : paiements combinés, caisse unique, annulation et modification des ventes
-- À exécuter UNE fois dans SQL Editor, après installation.sql. Aucune donnée n'est effacée.
alter table commandes add column parts jsonb;
alter table expenses add column en_caisse boolean not null default false;
update expenses set en_caisse=true where caisse_uid is not null;

create function etat_caisse() returns json language plpgsql stable security definer set search_path=public as $$
declare e numeric; d numeric; begin
 perform exige('caissier','gestionnaire','admin','proprietaire');
 select coalesce(sum(case when c.parts is null then case when c.pay='Espèces' then c.total else 0 end
   else (select coalesce(sum((x->>'v')::numeric),0) from jsonb_array_elements(c.parts) x where x->>'m'='Espèces') end),0) into e from commandes c where c.statut='payee' and c.closure_id is null;
 select coalesce(sum(montant),0) into d from expenses where en_caisse and not annule and closure_id is null;
 return json_build_object('especes',e,'depenses',d,'disponible',e-d);
end $$;

drop function payer(uuid,text);
create function payer(p_id uuid, p_parts jsonb, p_offert boolean default false) returns commandes language plpgsql security definer set search_path=public as $$
declare c commandes; s numeric; lib text; begin
 perform exige('caissier','gestionnaire','admin');
 select * into c from commandes where id=p_id for update; if not found then raise exception 'Commande inconnue'; end if;
 if c.statut='payee' then return c; end if;
 if c.statut<>'ouverte' then raise exception 'Commande annulée'; end if;
 if p_offert then
  if not a('gestionnaire','admin') then raise exception 'Seul le gestionnaire peut offrir'; end if; p_parts:='[]'; lib:='Offert';
 else
  if exists(select 1 from jsonb_array_elements(p_parts) x where x->>'m' not in('Espèces','Orange Money','Moov Money','Carte bancaire') or coalesce((x->>'v')::numeric,0)<=0) then raise exception 'Paiement invalide'; end if;
  select coalesce(sum((x->>'v')::numeric),0), string_agg(x->>'m',' + ') into s,lib from jsonb_array_elements(p_parts) x;
  if s<>c.total then raise exception 'La somme des paiements (%) ne correspond pas au total (%)',s,c.total; end if;
 end if;
 update commandes set lines=deduire(c.lines,null), cout=cout_de(c.lines), total=case when p_offert then 0 else total end, statut='payee', pay=lib, parts=p_parts, paye_t=now(), paye_jour=(now()-interval '4 hours')::date, caissier_uid=auth.uid(), caissier=mon_nom() where id=p_id returning * into c;
 return c;
end $$;

-- droit d'annuler ou de modifier : serveur et barman sur leurs ventes ; après clôture, la direction seulement
create function controle_vente(c commandes, p_motif text) returns void language plpgsql security definer set search_path=public as $$
begin
 perform exige('serveur','barman','caissier','gestionnaire','admin','proprietaire');
 if length(trim(coalesce(p_motif,'')))<3 then raise exception 'La justification est obligatoire'; end if;
 if a('serveur','barman') and c.uid<>auth.uid() then raise exception 'Vous ne pouvez agir que sur vos propres ventes'; end if;
 if c.closure_id is not null and not a('gestionnaire','admin','proprietaire') then raise exception 'Vente déjà clôturée : adressez-vous au gestionnaire'; end if;
end $$;

create or replace function annuler(p_id uuid, p_motif text) returns void language plpgsql security definer set search_path=public as $$
declare c commandes; x jsonb; k text; v text; d int; out jsonb:='[]'; begin
 select * into c from commandes where id=p_id for update; if not found or c.statut='annulee' then return; end if;
 perform controle_vente(c,p_motif);
 for x in select * from jsonb_array_elements(c.lines) loop
  d:=(x->>'deduit')::int-(x->>'servi')::int;
  if d>0 then for k,v in select * from jsonb_each_text(coalesce(x->'c','{}')) loop update stock set q=round(q+v::numeric*d,3) where id=k; end loop; end if;
  out:=out||jsonb_build_array(x||jsonb_build_object('deduit',(x->>'servi')::int));
 end loop;
 update commandes set statut='annulee', motif=p_motif, lines=out where id=p_id;
 insert into validations(par,type,ref,libelle,ancien) values(mon_nom(),'annulation',p_id::text,'Annulation du ticket N° '||c.num||' ('||c.total||' F) : '||p_motif,jsonb_build_object('statut',c.statut));
end $$;

create function modifier(p_id uuid, p_n int[], p_motif text) returns commandes language plpgsql security definer set search_path=public as $$
declare c commandes; x jsonb; k text; v text; n int; i int:=0; d int; out jsonb:='[]'; tot numeric:=0; begin
 select * into c from commandes where id=p_id for update; if not found or c.statut='annulee' then raise exception 'Vente annulée ou inconnue'; end if;
 perform controle_vente(c,p_motif);
 if c.closure_id is not null then raise exception 'Vente déjà clôturée : annulez-la puis saisissez-la de nouveau'; end if;
 if coalesce(array_length(p_n,1),0)<>jsonb_array_length(c.lines) then raise exception 'La vente a changé entre-temps, recommencez'; end if;
 for x in select * from jsonb_array_elements(c.lines) loop
  i:=i+1; n:=p_n[i]; if n is null or n<0 or n>999 then raise exception 'Quantité invalide'; end if;
  d:=(x->>'deduit')::int-greatest(n,(x->>'servi')::int);
  if d>0 then for k,v in select * from jsonb_each_text(coalesce(x->'c','{}')) loop update stock set q=round(q+v::numeric*d,3) where id=k; end loop; end if;
  if n>0 then out:=out||jsonb_build_array(x||jsonb_build_object('n',n,'servi',least((x->>'servi')::int,n),'deduit',least((x->>'deduit')::int,n))); tot:=tot+(x->>'p')::numeric*n; end if;
 end loop;
 if jsonb_array_length(out)=0 then raise exception 'Pour tout retirer, annulez la vente'; end if;
 insert into validations(par,type,ref,libelle,ancien) values(mon_nom(),'modification',p_id::text,'Modification du ticket N° '||c.num||' ('||c.total||' → '||tot||' F) : '||p_motif,to_jsonb(c));
 -- une vente déjà payée redevient à encaisser
 update commandes set lines=out, total=tot, cout=0, statut='ouverte', pay=null, parts=null, paye_t=null, paye_jour=null, caissier_uid=null, caissier=null, motif='Modifiée : '||p_motif where id=p_id returning * into c;
 return c;
end $$;

create or replace function decider(p_id bigint, p_ok boolean) returns void language plpgsql security definer set search_path=public as $$
declare v validations; c commandes; begin
 perform exige('proprietaire');
 select * into v from validations where id=p_id and statut='attente' for update; if not found then return; end if;
 if not p_ok then
  if v.type='prix' then perform set_config('kh.retour','1',true); update menu set data=v.ancien where id=v.ref; perform set_config('kh.retour','',true);
  elsif v.type='compte' then update profiles set role=v.ancien->>'role' where id=v.ref::uuid;
  elsif v.type='annulation' then select * into c from commandes where id=v.ref::uuid for update;
   update commandes set statut=v.ancien->>'statut', motif=null, lines=case when v.ancien->>'statut'='payee' then deduire(c.lines,null) else c.lines end where id=c.id;
  end if;
 end if;
 update validations set statut=case when p_ok then 'validee' else 'refusee' end, decide_par=mon_nom() where id=p_id;
end $$;

drop function depense(text,text,numeric,text,text,uuid);
create function depense(p_cat text, p_libelle text, p_montant numeric, p_justif text, p_photo text, p_en_caisse boolean) returns void language plpgsql security definer set search_path=public as $$
begin
 perform exige('gestionnaire','admin');
 if coalesce(trim(p_libelle),'')='' then raise exception 'Libellé manquant'; end if;
 if coalesce(trim(p_justif),'')='' and p_photo is null then raise exception 'Un justificatif est obligatoire (référence ou photo)'; end if;
 insert into expenses(par,cat,libelle,montant,justif,photo,en_caisse) values(mon_nom(),p_cat,p_libelle,p_montant,p_justif,p_photo,p_en_caisse);
end $$;

-- une seule caisse : la clôture reprend toutes les ventes et dépenses en cours
create or replace function cloturer(p_fond numeric, p_compte numeric) returns closures language plpgsql security definer set search_path=public as $$
declare c closures; cid bigint; d jsonb; e json; att numeric; begin
 perform exige('caissier','gestionnaire','admin');
 perform pg_advisory_xact_lock(hashtext('caisse'));
 if p_compte is null or p_compte<0 or coalesce(p_fond,0)<0 then raise exception 'Montant invalide'; end if;
 lock table commandes, expenses in share row exclusive mode;
 e:=etat_caisse(); att:=coalesce(p_fond,0)+(e->>'disponible')::numeric;
 insert into closures(uid,par,data) values(auth.uid(),mon_nom(),'{}') returning id into cid;
 update commandes set closure_id=cid where statut in('payee','annulee') and closure_id is null;
 update expenses set closure_id=cid where en_caisse and closure_id is null;
 d:=jsonb_build_object('fond',coalesce(p_fond,0),'compte',p_compte,'attendu',att,'ecart',p_compte-att,
  'ventes',coalesce((select jsonb_agg(jsonb_build_object('pay',pay,'parts',parts,'total',total,'statut',statut,'lines',lines,'caissier',caissier)) from commandes where closure_id=cid),'[]'),
  'depenses',coalesce((select jsonb_agg(jsonb_build_object('libelle',libelle,'montant',montant)) from expenses where closure_id=cid and not annule),'[]'),
  'impayes',coalesce((select jsonb_agg(jsonb_build_object('num',num,'table',tbl,'total',total) order by num) from commandes where statut='ouverte'),'[]'));
 update closures set data=d where id=cid returning * into c; return c;
end $$;

revoke execute on function etat_caisse(), payer(uuid,jsonb,boolean), controle_vente(commandes,text), modifier(uuid,int[],text), depense(text,text,numeric,text,text,boolean) from public,anon,authenticated;
grant execute on function etat_caisse(), payer(uuid,jsonb,boolean), modifier(uuid,int[],text), depense(text,text,numeric,text,text,boolean) to authenticated;
