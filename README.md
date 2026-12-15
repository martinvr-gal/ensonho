# Ensonho

Portal inmobiliario de vivendas xaponesas orientado principalmente ao público español.

## Estrutura

- `backend/`: API FastAPI e importación controlada desde Instagram Graph API.
- `frontend/`: frontend Next.js con renderizado de servidor.
- `database/schema.sql`: esquema de PostgreSQL para Supabase, baseado no UML.
- `tests/`: probas unitarias da API.

O backend usa SQLite por defecto en `backend/data/ensonho.db`, polo que pode
arrincar sen servizos externos. Para Supabase/PostgreSQL, executa
`database/schema.sql` no SQL Editor do proxecto Supabase e define `DATABASE_URL`
no ficheiro `.env`. O schema vincula os perfís con `auth.users` e crea o perfil
tras un rexistro ou inicio con Google. A configuración do provedor Google
realízase en Supabase Auth, non na base de datos. A API valida tokens Bearer
ES256 coas claves públicas de Supabase ou HS256 co `SUPABASE_JWT_SECRET`.

O proxecto Supabase de Ensonho está creado en `West EU (Ireland)` co plan Free.
`SUPABASE_URL`, `SUPABASE_PROJECT_REF` e o host do pooler están no `.env.example`.
Cando `SUPABASE_DB_PASSWORD` estea cuberto no `.env` local, o backend conectará
por TLS ao pooler de sesión de PostgreSQL; a URL constrúese separadamente para
non ter que escapar caracteres do contrasinal. Se queda baleiro, seguirá usando
SQLite. Non gardes o contrasinal da base nin a chave JWT no repositorio.

Para conservar as imaxes das importacións de Instagram, crea en Supabase Storage
un bucket privado chamado `instagram-import-media` e configura
`SUPABASE_SERVICE_ROLE_KEY` só no `backend/.env` local ou no xestor de segredos
do servidor. O backend descarga imaxes e miniaturas dos CDNs de Meta, gárdaas no
bucket e entrega URLs asinadas temporais; non poñas esa chave no frontend nin no
repositorio. As filas de `listing_import_media` relaciónanse co borrador de
`listing_imports` e poderanse asociar á vivenda cando se aprobe.

Para activar a conexión local, introduce o contrasinal PostgreSQL en
`backend/.env` na variable `SUPABASE_DB_PASSWORD`; non o escribas no terminal
que compartes nin no chat. A conexión usa o usuario `postgres.<project-ref>` e
o pooler de sesión de Supabase na porta 5432.

O modelo inclúe perfís e roles, catálogos de oferta e tipo de vivenda, vivendas,
estancias, medios e rexistros de importación con revisión pendente. A localización
gárdase como texto; latitude e lonxitude non se almacenan nesta versión.

Ao crear un perfil en Supabase asígnaselle automaticamente o rol `client`.
Nos rexistros de anunciantes este substitúese polo rol interno `owner`.
Para instalar esta regra nunha base xa existente, executa
`database/migrations/001_default_user_role.sql` no SQL Editor de Supabase.
A migración tamén asigna `client` aos perfís existentes sen ningún rol; non
promove usuarios a `admin`. Os roles de aplicación gárdanse en `user_roles` e
son distintos do rol `authenticated` do token de Supabase. A API usa
`authenticated` para as operacións xerais existentes; a revisión de
importacións comproba o rol `admin` en `user_roles` en cada petición.

O rexistro en `/register` permite crear unha conta de cliente ou anunciante.
Os anunciantes reciben o rol `owner` e poden indicar o seu usuario de
Instagram; introducir o nome non verifica que a
conta lles pertenza. En bases existentes, executa
`database/migrations/003_user_registration.sql`. A importación por data e a
conexión/verificación da conta de Instagram aínda non están implementadas;
ata entón, a importación por lotes queda restrinxida a `admin`.
En bases existentes, executa `database/migrations/014_exclusive_advertiser_role.sql`
para actualizar os roles e os novos rexistros de anunciantes.
Configura `<FRONTEND_URL>/login` nas URL de redirección permitidas de Supabase
Auth para os correos de confirmación. O acceso está dispoñible en `/login` e
acepta correo ou nome de usuario de Ensoño, tamén para a conta súper. A sesión
compártese entre pestanas abertas, sen gardala permanentemente no navegador.
En bases existentes
executa `database/migrations/005_usernames_and_source_owners.sql`; para perfís
antigos asigna como nome de usuario o nome existente só se é válido e único.
Os demais seguen podendo acceder por correo.

En «O meu perfil» pódense modificar os datos persoais e o nome de usuario; os
anunciantes poden editar tamén o Instagram. O correo móstrase sen opción de
cambialo. O cambio de contrasinal envía unha ligazón de recuperación ao correo actual; tamén
permite establecer un contrasinal nunha conta creada con Google.

`house_types` distingue casa independente (`一戸建て`), unidade nun edificio de
vivendas (`共同住宅`), casa adosada (`長屋建て`) e outros tipos. `Akiya` non é
un tipo de casa: indica que está baleira e debería ser un dato de ocupación
separado. `Machiya` e `kominka` describen estilos/tradicións que poden coincidir
con varias formas físicas, así que convén modelalos como etiquetas ou estilos
nunha evolución posterior. A modalidade de venda/aluguer vai en `offer_types`.

`room_types` contén 32 espazos e denominacións de planos xaponeses, entre eles
`washitsu`, `genkan`, `oshiire` e `DK/LDK`. Estes dous últimos son espazos
combinados; non se deberían duplicar como cociña, comedor e sala separados na
mesma planta. `1R/Studio` é unha denominación do plano completo, non dunha
estancia individual, e pode separarse a un futuro campo de distribución.

Crear anuncios en `POST /api/v1/listings` require un token con rol
`authenticated`, `owner` ou `admin`. O `owner_id` gárdase a partir do `sub` do
token. Se xa existía unha SQLite local anterior a este campo, os anuncios
previos reciben o propietario técnico `legacy` durante a migración automática.

## Arranque local

### Mensaxería

Cada ficha permite compartir un enlace compacto do propio sitio (`/v/…`), sen
servizos externos nin datos adicionais na base. Usa o menú de compartir do
dispositivo cando está dispoñible; se non, ofrece o enlace para copialo.
O enlace usa o dominio actual, que debe ser accesible para quen o reciba.

As baixadas calcúlanse respecto do primeiro prezo rexistrado ao publicar (ou do
primeiro prezo indicado máis tarde), separadamente para venda e alugueiro. Para
vivendas xa existentes, a migración `database/migrations/015_original_listing_prices.sql`
toma o prezo actual como referencia, xa que o anterior non está dispoñible.
A ficha mostra tamén ese primeiro prezo na moeda na que foi rexistrado.

As subscricións dos anunciantes asígnanse manualmente desde a conta súper:
Gratuíta, Benzaiten ou Daikokuten. Os anunciantes novos comezan no plan
gratuíto, que permite usar respostas predeterminadas pero non personalizalas
nin crear respostas propias. Os plans de pagamento permiten ambas as cousas.
Ao baixar ao plan gratuíto, os modelos personalizados deixan de estar
dispoñibles, sen borralos. A conta súper pode rexistrar suplementos de axentes
e mega promocións desde a ventá de cada anunciante; Benzaiten admite ata cinco axentes adicionais. Non hai pagamentos integrados e os límites de
axentes e promocións aplicaranse cando se implementen esas funcionalidades.
En bases existentes, executa `database/migrations/018_advertiser_subscriptions.sql`;
esta migración asigna o plan gratuíto aos anunciantes e elimina os seus
modelos personalizados anteriores, incluídas modificacións dos predeterminados.
Se cambia a moeda, compáranse os importes cos tipos de cambio actuais; sen eles
non se mostra a porcentaxe. Esta pode variar ao cambiar os tipos de cambio.
As contas cliente poden marcar vivendas publicadas como favoritas e consultalas
en «As miñas favoritas». As arquivadas ocúltanse ata que se volvan publicar.
As favoritas pódense ordenar por prezo de venda ou alugueiro, habitacións,
superficie e prefectura. Os valores ausentes aparecen ao final; para comparar
prezos de distintas moedas son necesarios os tipos de cambio.
Ao iniciar unha nova conversa, a vivenda engádese automaticamente ás favoritas
do cliente; se este a retira, as seguintes mensaxes non a volven engadir.
En bases existentes, executa `database/migrations/016_favorite_listings.sql`.
A campá presenta xuntas as conversas con mensaxes sen ler e os avisos de favoritas,
ordenados pola actividade máis recente. O menú de conta amosa os contadores
separados para mensaxería e avisos de favoritas sen ler.
Estes avisan de baixadas respecto do prezo inmediatamente anterior, vendas e
vivendas non dispoñibles. Na mesma moeda notifícase calquera baixada; se cambia
a moeda, só as superiores ao 5 %. Se faltan tipos de cambio, o aviso queda
pendente e calcúlase co tipo dispoñible ao consultar de novo as notificacións.
Este límite non afecta á porcentaxe visible xunto ao prezo. Abrir un aviso
márcao como lido; borralo sen abrilo ocúltao pero mantén o contador e o sinal
na vivenda favorita ata usar «Marcar todos os avisos como lidos». Esta acción
tamén marca como lidas todas as mensaxes recibidas pendentes.
Ao entrar nunha vivenda desde favoritas, os seus avisos quedan lidos e
retíranse da campá, incluídos os que xa se ocultaran previamente.

O anunciante pode marcar unha vivenda en venda como vendida. Segue visible
durante sete días e despois só poden acceder a ela o seu anunciante e a conta
súper; tamén deixa de aparecer nas favoritas. `SOLD_VISIBILITY_DAYS` permite
configurar ese prazo en días (mínimo 1). Os enlaces asinados das imaxes de vivendas vendidas
que se entreguen durante ese prazo caducan como máximo ao finalizar este.
En bases existentes, executa `database/migrations/017_favorite_alerts_sold.sql`.

Unha persoa con conta pode contactar desde unha vivenda publicada cun anunciante
identificado. Créase unha conversa por comprador e vivenda; as respostas, o
primeiro contacto e os cambios de estado quedan rexistrados. Ao enviar desde a
ficha, a mensaxe confírmase e a persoa permanece na vivenda. As dúas
partes poden consultar a conversa e as mensaxes sen ler desde «Mensaxería» no
menú de conta. As conversas aparecen en tarxetas e ábrense nunha xanela que se
pode pechar para volver á lista. A vista actualízase ao entrar ou co botón de actualizar, non en
tempo real. Só o anunciante pode ver e cambiar o estado da operación: consulta,
interese formal, negociación, venda pechada ou venda truncada. Negociación abrangue
desde a primeira oferta ata que se pecha ou se trunca a venda. O estado é unha declaración, non unha proba
de venda. As conversas consérvanse se se elimina a vivenda.
O anunciante pode escoller respostas predeterminadas na conversa; estas
substitúen o texto da mensaxe para revisalo antes de enviar. No menú da conta
pode personalizar os modelos comúns e crear, editar e eliminar modelos propios.
Os modelos comúns e propios pódense deshabilitar para ocultalos no chat e volver habilitar sen perder os seus textos.
Os textos personalizados gárdanse na conta e úsanse tal como foron escritos,
tamén cando se cambia o idioma da aplicación.
Ao abrir unha conversa móstranse as dez mensaxes máis recentes; ao desprazarse
cara arriba cárganse máis. Un botón permite volver ao final da conversa. O contador
do menú de conta indica cantas conversas teñen mensaxes sen ler.
As mensaxes recibidas márcanse como lidas ao velas na conversa ou ao escoller
«Marcar todos os avisos como lidos» na campá.
Na vista «As miñas vivendas», o anunciante pode filtrar as súas publicacións
cos mesmos criterios de busca que na lista pública. «Arquivadas» só inclúe
vivendas arquivadas polo anunciante; as importacións rexeitadas permanecen na
revisión da conta súper.

Non se poden contactar importacións sen propietario identificado. Os avisos por
correo e os recordatorios aínda non están implementados: cómpre configurar e
integrar un servizo de correo máis adiante. Non se envían mensaxes nin datos a
ningún servizo de correo nesta versión.

En PostgreSQL/Supabase executa `database/migrations/007_messaging.sql` antes de
usar a mensaxería e `database/migrations/008_seller_conversation_status.sql`
para actualizar os estados. Os estados anteriores de visita, negociación e sen
interese pasan a consulta; o historial orixinal consérvase. As táboas teñen RLS activada sen acceso directo para clientes:
o acceso ás conversas realízase a través da API, que verifica os participantes.
Para engadir os estados de negociación e venda truncada executa tamén
`database/migrations/013_conversation_additional_statuses.sql`.
Executa tamén `database/migrations/009_message_templates.sql` e
`database/migrations/010_default_template_customization.sql` para os modelos, e
`database/migrations/011_disabled_default_templates.sql` para poder deshabilitar os modelos comúns e
`database/migrations/012_personal_template_visibility.sql` para os modelos propios.
Antes dun despregamento real hai que definir as políticas de conservación,
privacidade, moderación e tratamento das solicitudes de borrado.

### API

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```

A API estará dispoñible en `http://127.0.0.1:8000`. A documentación interactiva está en `/docs`.

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

O frontend estará dispoñible en `http://localhost:3000`.

### Acceso e revisión de importacións

Iníciase sesión coa conta súper desde o acceso normal; as opcións de revisión,
rexeitadas e subscricións aparecen no menú da conta. En `/candidates` revísanse as
importacións pendentes. Só os usuarios co rol `admin` poden consultar ou aprobar
estes borradores. Ao aprobar un, créase unha vivenda publicada coas imaxes
almacenadas; `/homes` mostra exclusivamente vivendas publicadas. Revisa os
datos e os dereitos de uso das imaxes e do texto antes de publicar.
Os campos suxírense a partir do texto orixinal, tamén para importacións xa
existentes. Se non se identifica un dato con claridade, queda baleiro; os
prezos gárdanse na moeda orixinal (JPY, USD ou EUR), sen convertelos ao
aprobar; cando hai unha conversión aproximada xunto ao prezo en iens,
priorízase o importe en iens. A modalidade é venda por defecto cando non se detecta outra.
En bases PostgreSQL existentes executa `database/migrations/004_original_currencies.sql`;
os importes previos en iens consérvanse. SQLite actualízase ao iniciar a API.

Na cabeceira pode escollerse a moeda de visualización; a preferencia gárdase no
navegador. `/homes` mostra as conversións aproximadas xunto ao prezo orixinal;
na ficha, o prezo aparece na moeda seleccionada e o prezo de publicación
figura por separado. As conversións usan os tipos de referencia diarios do BCE. A API
consulta o BCE en cada petición e a web actualiza os tipos cada minuto; tanto a
lista como a ficha amosan a data e hora da consulta; na ficha poden consultarse
coa axuda situada xunto ao prezo. O BCE non fornece
cotizacións en tempo real: publica referencias normalmente unha vez por día
laborable. Estes tipos son informativos, non prezos finais. Se o BCE non está
dispoñible ou os datos teñen máis de sete días, amósase só o importe orixinal
cun aviso.

O buscador filtra por cidade, prefectura, superficie construída, dormitorios e
prezo. As tarxetas indican o nome de usuario do vendedor (ou o seu nome se non
ten usuario); cando unha importación non ten propietario identificado, indícase
que non está dispoñible. O filtro de prefectura ofrece suxestións mentres se escribe. Na portada
e nos resultados, o mapa permite escoller primeiro unha rexión e despois unha prefectura,
conservando os demais filtros introducidos. Os resultados mostran a prefectura
escollida no mapa e a busca desprázase á lista. O mapa procede de
[@svg-maps/japan](https://github.com/VictorCazanave/svg-maps/tree/master/packages/japan),
adaptado da obra de [MapSVG](https://mapsvg.com/maps/japan), baixo
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Os resultados páxinasanse de 10 en 10 por defecto, con opcións de 5 ou 20;
ao volver da ficha á lista consérvanse os filtros e a páxina. O botón da ficha
volve á páxina anterior, ou ao inicio se non hai historial. A última busca válida tamén
se conserva na lapela ao volver a «Vivendas publicadas» desde outras páxinas;
unha busca nova substitúea. O rango de prezo require
escoller compra ou aluguer e queda expresado na
moeda seleccionada ao buscar. Os anuncios sen o dato solicitado non coinciden
co filtro; se non hai tipos de cambio, só se comparan os prezos na moeda da
busca e amósase un aviso. A revisión permite comprobar e editar o número de
dormitorios detectado expresamente; unha distribución como 5LDK non confirma
por si soa que haxa cinco dormitorios. Nas bases PostgreSQL existentes executa
`database/migrations/006_listing_bedrooms.sql`.
Ao pechar a sesión elimínase a busca gardada nesa lapela.

Nas navegacións, operacións de gardado e cargas de vivendas que se alongan,
amósase unha capa de carga que bloquea a interacción ata remataren. As consultas
periódicas en segundo plano non interrompen a navegación.
Os candidatos móstranse dun en un: pódense pospoñer ao final ou enviar á
arquivo, desde o que se poden restaurar sen publicalos. En bases existentes
executa `database/migrations/002_candidate_defer.sql` antes de usar esta cola.
As contas co rol de anunciante teñen «As miñas vivendas» no menú de conta:
poden editar os seus anuncios publicados ou arquivados, arquivalos, republicalos
ou eliminalos definitivamente tras confirmación. Os cambios publicados son
inmediatos. As vivendas arquivadas aparecen tamén no arquivo administrativo,
onde o administrador pode republicalas. O propietario pode consultar as súas
importacións rexeitadas. A eliminación borra o anuncio, pero conserva a
importación e as súas imaxes compartidas como rexistro da fonte.
Desde «Rexistrar vivenda» o propietario pode publicar directamente e achegar
ata 10 fotos JPEG, PNG ou WebP de ata 15 MB cada unha e 50 MB en total. As fotos cargadas polo
propietario elimínanse ao eliminar definitivamente o anuncio.
Tamén se pode importar unha publicación indicando o enlace e o usuario dunha
conta profesional de Instagram. Busca ata 2000 publicacións mediante Business
Discovery; as contas persoais e algunhas contas restrinxidas non son accesibles.
O propietario debe revisar e editar a proposta e comprobar os dereitos de uso
antes de publicala. As imaxes accesibles da publicación cópianse a Storage ao
publicar e poden combinarse con fotos do dispositivo. O acceso depende dos
permisos e da dispoñibilidade da API de Meta.
As contas de fontes de Instagram poden asociarse explicitamente a perfís de
propietario en `instagram_source_owners`, sen alterar quen fixo a importación.
Esta asociación non verifica a identidade nin a titularidade da vivenda.
As contas de proba creadas para as fontes existentes usan correos `.invalid`:
non reciben mensaxes nin poden recuperar o contrasinal por correo; é preciso
substituír os datos e verificar a identidade antes dun uso real.

Para recuperar o contrasinal, selecciona «Recuperar contrasinal» no acceso ou
entra en `/recover` e introduce o correo. O enlace recibido abre `/recover`, onde se establece
o novo contrasinal en Supabase. Configura `FRONTEND_URL` no backend e engade
`<FRONTEND_URL>/recover` ás URL de redirección permitidas en Supabase Auth.
En local o valor predeterminado é `http://localhost:3000`: abre o correo no
mesmo ordenador onde estea a funcionar o frontend. Se a API non está no
enderezo local predeterminado, configura `NEXT_PUBLIC_API_URL` no frontend e
axusta `CORS_ORIGINS` no backend. En produción usa HTTPS para ambos servizos.
O acceso con Google usa Supabase Auth con PKCE. En Google Cloud crea un cliente
OAuth de tipo web, configura a pantalla de consentimento e engade a URL de
callback de Supabase que aparece no provedor Google do panel de Supabase como
URI de redirección autorizada. En Supabase Auth activa Google co seu ID e
segredo, e autoriza `<FRONTEND_URL>/auth/callback` en **URL Configuration**.
No frontend define `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`
coa URL do proxecto e a súa chave pública (anon ou publishable), e recompila.
Nunca uses a chave service role no frontend. Se Google está en modo de probas,
engade as contas de proba permitidas na pantalla de consentimento.

Unha primeira entrada con Google crea unha conta cliente mediante o trigger de
Supabase; non concede o rol de anunciante. As contas existentes conservan os
seus roles, segundo as regras de vinculación de identidades de Supabase. O fluxo
debe comezar e rematar na mesma lapela. Os avisos de erros da configuración ou
da autenticación móstranse no acceso; sen configurar o provedor non se pode
completar unha proba real con Google.

As páxinas informativas están en `/info/buying`, `/info/costs`, `/info/akiya`,
`/info/living`, `/info/faq`, `/info/contact` e `/info/about`. As guías inclúen
fontes e data de consulta; deben revisarse cando cambien as normas. O enderezo
da páxina de contacto é un exemplo non operativo e a historia do proxecto está
pendente de completar.

## Variables de contorno

Copia `.env.example` a `.env` no backend. Para importar publicacións reais é necesario configurar un token válido de Instagram Graph API. O scaffold non fai scraping de Instagram.

## Próximos pasos

1. Configurar Supabase/PostgreSQL e executar `database/schema.sql`.
2. Engadir autenticación e políticas RLS.
3. Conectar a importación coa API Graph e gardar os borradores na base de datos.
4. Engadir busca, mapas, POI, calendario e reservas.
