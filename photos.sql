-- Photos des articles (facultatif) : à exécuter UNE fois, après installation.sql
create table photos(id text primary key, img text not null check(img like 'data:image/%' and length(img)<200000));
alter table photos enable row level security;
create policy l on photos for select using(mon_role()<>'aucun');
create policy c on photos for insert with check(a('gestionnaire','admin'));
create policy m on photos for update using(a('gestionnaire','admin'));
revoke all on photos from anon,authenticated;
grant select,insert,update on photos to authenticated;
