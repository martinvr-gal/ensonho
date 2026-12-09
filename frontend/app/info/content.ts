import { type Locale } from "../i18n";

export const topics = ["buying", "costs", "akiya", "living", "faq", "contact", "about"] as const;
export type Topic = (typeof topics)[number];
type Source = { label: string; url: string };
type Article = {
  title: string;
  intro: string;
  sections: { title: string; paragraphs: string[] }[];
  sources?: Source[];
  reviewed?: boolean;
};

const links = {
  transactions: "https://www.mlit.go.jp/report/press/totikensangyo13_hh_000269.html",
  reporting: "https://www.boj.or.jp/about/services/tame/youshiki/t-houkoku-g/nregt22.pdf",
  taxes: "https://www.tax.metro.tokyo.lg.jp/scene/real_estate",
  nationalTaxes: "https://www.nta.go.jp/english/taxes/index.htm",
  akiya: "https://www.mlit.go.jp/jutakukentiku/house/jutakukentiku_house_tk3_000035.html",
  hazards: "https://disaportal.gsi.go.jp/",
  residents: "https://www.moj.go.jp/isa/support/portal/",
};

export const articles: Record<Locale, Record<Topic, Article>> = {
  gl: {
    buying: {
      title: "Comprar en Xapón sendo estranxeiro",
      intro: "Unha primeira orientación para explorar unha compra con tempo e co asesoramento adecuado.",
      sections: [
        { title: "Propiedade e residencia", paragraphs: [
          "As persoas estranxeiras poden adquirir inmobles en Xapón, pero as condicións e os trámites dependen do inmoble e da situación da persoa compradora. Comproba tamén posibles limitacións sobre o uso do solo ou a localización.",
          "Comprar unha vivenda non concede por si só un visado nin un permiso de residencia. Consulta por separado os requisitos de entrada e residencia coa autoridade competente.",
        ] },
        { title: "Antes de facer unha oferta", paragraphs: [
          "Revisa o rexistro, os dereitos sobre a casa e o terreo, as cargas, os límites e o acceso á vía pública. A casa e o terreo poden ter situacións ou dereitos distintos.",
          "Visita o inmoble e solicita unha inspección independente. Pide explicacións e tradución dos documentos antes de asinar ou entregar unha sinal.",
        ] },
        { title: "Contrato, pagamento e rexistro", paragraphs: [
          "Acorda por escrito o prezo, as condicións, os prazos e o reparto de gastos. Un profesional inmobiliario e un especialista en rexistro poden axudarche a comprender os documentos e completar a transmisión.",
          "As persoas non residentes poden ter obrigas de comunicación sobre a adquisición. Confirma co teu asesor se corresponde presentar un informe ao Banco de Xapón e cales son os prazos aplicables.",
        ] },
      ],
      sources: [
        { label: "MLIT: documentos sobre transaccións inmobiliarias (xaponés e inglés; 2014)", url: links.transactions },
        { label: "Banco de Xapón: guía de comunicación de adquisición por non residentes (xaponés, PDF)", url: links.reporting },
        { label: "Axencia de Inmigración: apoio á vida de persoas estranxeiras", url: links.residents },
      ],
      reviewed: true,
    },
    costs: {
      title: "Custos de compra e mantemento",
      intro: "O prezo anunciado é só unha parte do orzamento. Solicita un cálculo individual antes de comprometerte.",
      sections: [
        { title: "No momento da compra", paragraphs: [
          "Conta cos posibles honorarios de intermediación e profesionais, impostos de adquisición e rexistro, gastos contractuais, tradución e, se hai financiamento, os custos do préstamo.",
          "Engade comisións bancarias, cambio de moeda e transferencias internacionais. Os importes e a base de cálculo varían segundo a operación; non asumas que todos os impostos se calculan sobre o prezo de compra.",
        ] },
        { title: "Despois da compra", paragraphs: [
          "Reserva fondos para impostos periódicos sobre a propiedade, seguros, subministracións, mantemento e reparacións. Nun piso pode haber cotas de comunidade, administración e fondo de reparacións.",
          "Se vives fóra de Xapón, pregunta por unha persoa encargada da xestión e polas posibles obrigas fiscais cando se aluga ou vende o inmoble.",
        ] },
        { title: "Presuposto prudente", paragraphs: [
          "Solicita presupostos de inspección e obras antes de comprar e engade unha reserva para imprevistos. Comproba condicións e posibles axudas co concello: non son automáticas.",
        ] },
      ],
      sources: [
        { label: "Facenda de Toquio: impostos segundo a operación (exemplo local, xaponés)", url: links.taxes },
        { label: "Axencia Tributaria Nacional: información fiscal (inglés)", url: links.nationalTaxes },
      ],
      reviewed: true,
    },
    akiya: {
      title: "Guía de akiya",
      intro: "Akiya describe unha vivenda baleira; non é un tipo arquitectónico nin unha garantía de que sexa barata ou habitable.",
      sections: [
        { title: "Que revisar", paragraphs: [
          "O tempo desocupada e o estado varían moito. Revisa estrutura, cuberta, humidades, termitas, instalacións, illamento e posibles custos de retirada de obxectos cun técnico independente.",
          "Comproba os dereitos sobre o terreo, os lindes, o acceso e se as obras ou unha reconstrución son viables. Non presupós que toda parcela permita reconstruír.",
        ] },
        { title: "Riscos e vida cotiá", paragraphs: [
          "Consulta os mapas oficiais de inundacións, desprendementos e outros riscos; complementa esa información co concello e unha visita. Revisa transporte, hospitais, conexión a internet e servizos.",
        ] },
        { title: "Mantemento e axudas", paragraphs: [
          "Unha vivenda baleira tamén require coidado. Pregunta ao concello por obrigas locais e posibles axudas de rehabilitación; condicións, prazos e dispoñibilidade cambian.",
        ] },
      ],
      sources: [
        { label: "MLIT: medidas e recursos sobre vivendas baleiras (xaponés)", url: links.akiya },
        { label: "Portal oficial de mapas de risco (xaponés)", url: links.hazards },
      ],
      reviewed: true,
    },
    living: {
      title: "Vivir en Xapón",
      intro: "Un lugar é máis ca unha casa: coñece a zona e os trámites antes de facer plans a longo prazo.",
      sections: [
        { title: "Residencia e trámites", paragraphs: [
          "Infórmate sobre o tipo de visado ou residencia adecuado á túa situación e os trámites municipais que poidan corresponder. Ter unha propiedade non substitúe estes requisitos.",
        ] },
        { title: "Servizos e desprazamentos", paragraphs: [
          "Comproba a distancia a tendas, escolas, centros de saúde e transporte público, así como a frecuencia real dos servizos. Nalgunhas zonas rurais depender dun coche pode ser importante.",
          "Investiga a cobertura de internet, as subministracións, a recollida de residuos e as normas da comunidade local.",
        ] },
        { title: "Clima e seguridade", paragraphs: [
          "O clima, a neve, a humidade e os riscos naturais cambian moito segundo a rexión. Consulta mapas oficiais, rutas de evacuación e información do concello.",
        ] },
      ],
      sources: [
        { label: "Axencia de Inmigración: guía e recursos para residentes estranxeiros", url: links.residents },
        { label: "Portal oficial de mapas de risco (xaponés)", url: links.hazards },
      ],
      reviewed: true,
    },
    faq: {
      title: "Preguntas frecuentes e glosario",
      intro: "Algúns conceptos para comezar a interpretar os anuncios de vivendas xaponesas.",
      sections: [
        { title: "Podo vivir en Xapón por mercar unha casa?", paragraphs: ["A compra non concede por si mesma un visado nin dereito de residencia. Consulta os requisitos aplicables á túa situación coa autoridade migratoria."] },
        { title: "Que é unha akiya?", paragraphs: ["Unha vivenda baleira. Pode ser unha casa ou outro tipo de vivenda; o seu estado e prezo varían."] },
        { title: "Que significan machiya e kominka?", paragraphs: ["Machiya adoita referirse a unha vivenda tradicional urbana; kominka, a unha casa tradicional xaponesa. Son descricións de estilo ou tradición, non garantías sobre o estado do inmoble."] },
        { title: "Que significan LDK e DK?", paragraphs: ["Son abreviaturas de distribución: LDK combina sala de estar, comedor e cociña; DK combina comedor e cociña. O número anterior adoita indicar habitacións adicionais, pero convén revisar o plano."] },
        { title: "Que diferenza hai entre superficie construída e finca?", paragraphs: ["A superficie construída refírese á edificación; a da finca, ao terreo. Comproba os datos oficiais e que partes se inclúen en cada medida."] },
      ],
      sources: [
        { label: "Axencia de Inmigración: información para residentes estranxeiros", url: links.residents },
        { label: "MLIT: información sobre vivendas baleiras (xaponés)", url: links.akiya },
      ],
      reviewed: true,
    },
    contact: {
      title: "Contacto e axuda",
      intro: "Estamos preparando unha canle para recibir consultas sobre a web e as vivendas.",
      sections: [
        { title: "Correo de exemplo", paragraphs: [
          "ensonho@nihon.com",
          "Este enderezo é un exemplo e non está confirmado nin operativo. Non envíes datos persoais nin consultas a este correo; publicaremos unha canle real cando estea dispoñible.",
        ] },
        { title: "Mentres tanto", paragraphs: ["Consulta as guías e os recursos oficiais enlazados nesta web. Para decisións legais, fiscais ou técnicas, acode a profesionais cualificados."] },
      ],
    },
    about: {
      title: "Sobre o proxecto",
      intro: "Ensoño Xapón é un punto de encontro para descubrir vivendas xaponesas e informarse antes de dar o seguinte paso.",
      sections: [
        { title: "Como naceu a idea", paragraphs: ["A historia persoal detrás deste proxecto está pendente de completar. Aquí contaremos como naceu a idea e que queremos construír."] },
        { title: "Que atoparás aquí", paragraphs: ["Vivendas publicadas, recursos para entender o proceso de compra e información para coñecer mellor a vida en Xapón."] },
      ],
    },
  },
  es: {
    buying: {
      title: "Comprar en Japón siendo extranjero",
      intro: "Una primera orientación para explorar una compra con tiempo y el asesoramiento adecuado.",
      sections: [
        { title: "Propiedad y residencia", paragraphs: [
          "Las personas extranjeras pueden adquirir inmuebles en Japón, pero las condiciones y trámites dependen del inmueble y de la situación de la persona compradora. Comprueba también posibles limitaciones sobre el uso del suelo o la ubicación.",
          "Comprar una vivienda no concede por sí solo un visado ni un permiso de residencia. Consulta por separado los requisitos de entrada y residencia con la autoridad competente.",
        ] },
        { title: "Antes de hacer una oferta", paragraphs: [
          "Revisa el registro, los derechos sobre la casa y el terreno, las cargas, los límites y el acceso a la vía pública. La casa y el terreno pueden tener situaciones o derechos distintos.",
          "Visita el inmueble y solicita una inspección independiente. Pide explicaciones y traducción de los documentos antes de firmar o entregar una señal.",
        ] },
        { title: "Contrato, pago y registro", paragraphs: [
          "Acuerda por escrito el precio, las condiciones, los plazos y el reparto de gastos. Un profesional inmobiliario y un especialista en registro pueden ayudarte a comprender los documentos y completar la transmisión.",
          "Las personas no residentes pueden tener obligaciones de comunicación sobre la adquisición. Confirma con tu asesor si corresponde presentar un informe al Banco de Japón y los plazos aplicables.",
        ] },
      ],
      sources: [
        { label: "MLIT: documentos sobre transacciones inmobiliarias (japonés e inglés; 2014)", url: links.transactions },
        { label: "Banco de Japón: guía de comunicación de adquisición por no residentes (japonés, PDF)", url: links.reporting },
        { label: "Agencia de Inmigración: apoyo a la vida de personas extranjeras", url: links.residents },
      ],
      reviewed: true,
    },
    costs: {
      title: "Costes de compra y mantenimiento",
      intro: "El precio anunciado es solo una parte del presupuesto. Solicita un cálculo individual antes de comprometerte.",
      sections: [
        { title: "En el momento de la compra", paragraphs: [
          "Cuenta con los posibles honorarios de intermediación y profesionales, impuestos de adquisición y registro, gastos contractuales, traducción y, si hay financiación, los costes del préstamo.",
          "Añade comisiones bancarias, cambio de moneda y transferencias internacionales. Los importes y la base de cálculo varían según la operación; no asumas que todos los impuestos se calculan sobre el precio de compra.",
        ] },
        { title: "Después de la compra", paragraphs: [
          "Reserva fondos para impuestos periódicos sobre la propiedad, seguros, suministros, mantenimiento y reparaciones. En un piso puede haber cuotas de comunidad, administración y fondo de reparaciones.",
          "Si vives fuera de Japón, pregunta por una persona encargada de la gestión y por las posibles obligaciones fiscales cuando se alquila o vende el inmueble.",
        ] },
        { title: "Presupuesto prudente", paragraphs: ["Solicita presupuestos de inspección y obras antes de comprar y añade una reserva para imprevistos. Comprueba condiciones y posibles ayudas con el ayuntamiento: no son automáticas."] },
      ],
      sources: [
        { label: "Hacienda de Tokio: impuestos según la operación (ejemplo local, japonés)", url: links.taxes },
        { label: "Agencia Tributaria Nacional: información fiscal (inglés)", url: links.nationalTaxes },
      ],
      reviewed: true,
    },
    akiya: {
      title: "Guía de akiya",
      intro: "Akiya describe una vivienda vacía; no es un tipo arquitectónico ni una garantía de que sea barata o habitable.",
      sections: [
        { title: "Qué revisar", paragraphs: [
          "El tiempo desocupada y el estado varían mucho. Revisa estructura, cubierta, humedades, termitas, instalaciones, aislamiento y posibles costes de retirada de objetos con un técnico independiente.",
          "Comprueba los derechos sobre el terreno, los lindes, el acceso y si las obras o una reconstrucción son viables. No presupongas que toda parcela permita reconstruir.",
        ] },
        { title: "Riesgos y vida cotidiana", paragraphs: ["Consulta los mapas oficiales de inundaciones, desprendimientos y otros riesgos; complementa esa información con el ayuntamiento y una visita. Revisa transporte, hospitales, conexión a internet y servicios."] },
        { title: "Mantenimiento y ayudas", paragraphs: ["Una vivienda vacía también requiere cuidado. Pregunta al ayuntamiento por obligaciones locales y posibles ayudas de rehabilitación; condiciones, plazos y disponibilidad cambian."] },
      ],
      sources: [
        { label: "MLIT: medidas y recursos sobre viviendas vacías (japonés)", url: links.akiya },
        { label: "Portal oficial de mapas de riesgo (japonés)", url: links.hazards },
      ],
      reviewed: true,
    },
    living: {
      title: "Vivir en Japón",
      intro: "Un lugar es más que una casa: conoce la zona y los trámites antes de hacer planes a largo plazo.",
      sections: [
        { title: "Residencia y trámites", paragraphs: ["Infórmate sobre el tipo de visado o residencia adecuado a tu situación y los trámites municipales que puedan corresponder. Tener una propiedad no sustituye estos requisitos."] },
        { title: "Servicios y desplazamientos", paragraphs: [
          "Comprueba la distancia a tiendas, escuelas, centros de salud y transporte público, así como la frecuencia real de los servicios. En algunas zonas rurales depender de un coche puede ser importante.",
          "Investiga la cobertura de internet, los suministros, la recogida de residuos y las normas de la comunidad local.",
        ] },
        { title: "Clima y seguridad", paragraphs: ["El clima, la nieve, la humedad y los riesgos naturales cambian mucho según la región. Consulta mapas oficiales, rutas de evacuación e información del ayuntamiento."] },
      ],
      sources: [
        { label: "Agencia de Inmigración: guía y recursos para residentes extranjeros", url: links.residents },
        { label: "Portal oficial de mapas de riesgo (japonés)", url: links.hazards },
      ],
      reviewed: true,
    },
    faq: {
      title: "Preguntas frecuentes y glosario",
      intro: "Algunos conceptos para empezar a interpretar los anuncios de viviendas japonesas.",
      sections: [
        { title: "¿Puedo vivir en Japón por comprar una casa?", paragraphs: ["La compra no concede por sí misma un visado ni derecho de residencia. Consulta los requisitos aplicables a tu situación con la autoridad migratoria."] },
        { title: "¿Qué es una akiya?", paragraphs: ["Una vivienda vacía. Puede ser una casa u otro tipo de vivienda; su estado y precio varían."] },
        { title: "¿Qué significan machiya y kominka?", paragraphs: ["Machiya suele referirse a una vivienda tradicional urbana; kominka, a una casa tradicional japonesa. Son descripciones de estilo o tradición, no garantías sobre el estado del inmueble."] },
        { title: "¿Qué significan LDK y DK?", paragraphs: ["Son abreviaturas de distribución: LDK combina sala de estar, comedor y cocina; DK combina comedor y cocina. El número anterior suele indicar habitaciones adicionales, pero conviene revisar el plano."] },
        { title: "¿Qué diferencia hay entre superficie construida y finca?", paragraphs: ["La superficie construida se refiere a la edificación; la de la finca, al terreno. Comprueba los datos oficiales y qué partes se incluyen en cada medida."] },
      ],
      sources: [
        { label: "Agencia de Inmigración: información para residentes extranjeros", url: links.residents },
        { label: "MLIT: información sobre viviendas vacías (japonés)", url: links.akiya },
      ],
      reviewed: true,
    },
    contact: {
      title: "Contacto y ayuda",
      intro: "Estamos preparando un canal para recibir consultas sobre la web y las viviendas.",
      sections: [
        { title: "Correo de ejemplo", paragraphs: ["ensonho@nihon.com", "Esta dirección es un ejemplo y no está confirmada ni operativa. No envíes datos personales ni consultas a este correo; publicaremos un canal real cuando esté disponible."] },
        { title: "Mientras tanto", paragraphs: ["Consulta las guías y los recursos oficiales enlazados en esta web. Para decisiones legales, fiscales o técnicas, acude a profesionales cualificados."] },
      ],
    },
    about: {
      title: "Sobre el proyecto",
      intro: "Ensueño Japón es un punto de encuentro para descubrir viviendas japonesas e informarse antes de dar el siguiente paso.",
      sections: [
        { title: "Cómo nació la idea", paragraphs: ["La historia personal detrás de este proyecto está pendiente de completar. Aquí contaremos cómo nació la idea y qué queremos construir."] },
        { title: "Qué encontrarás aquí", paragraphs: ["Viviendas publicadas, recursos para entender el proceso de compra e información para conocer mejor la vida en Japón."] },
      ],
    },
  },
  en: {
    buying: {
      title: "Buying in Japan as a foreign national",
      intro: "A starting point for exploring a purchase carefully and with the right professional advice.",
      sections: [
        { title: "Ownership and residence", paragraphs: [
          "Foreign nationals can acquire property in Japan, but conditions and procedures depend on the property and the buyer's circumstances. Check any restrictions related to land use or location.",
          "Buying a home does not in itself grant a visa or residence status. Check entry and residence requirements separately with the relevant authority.",
        ] },
        { title: "Before making an offer", paragraphs: [
          "Check the registry, rights over the building and land, encumbrances, boundaries and access to a public road. The building and land may have different rights or circumstances.",
          "Visit the property and request an independent inspection. Ask for explanations and translations of documents before signing or paying a deposit.",
        ] },
        { title: "Contract, payment and registration", paragraphs: [
          "Agree the price, conditions, deadlines and allocation of costs in writing. A real estate professional and a registration specialist can help you understand the documents and complete the transfer.",
          "Non-residents may have reporting obligations when acquiring property. Ask your adviser whether a report to the Bank of Japan is required and which deadlines apply.",
        ] },
      ],
      sources: [
        { label: "MLIT: real estate transaction documents (Japanese and English; 2014)", url: links.transactions },
        { label: "Bank of Japan: reporting property acquisition by non-residents (Japanese, PDF)", url: links.reporting },
        { label: "Immigration Services Agency: support for foreign residents", url: links.residents },
      ],
      reviewed: true,
    },
    costs: {
      title: "Purchase and ownership costs",
      intro: "The asking price is only part of the budget. Request an individual estimate before committing.",
      sections: [
        { title: "At purchase", paragraphs: [
          "Allow for possible brokerage and professional fees, acquisition and registration taxes, contract costs, translation and, if financing, loan costs.",
          "Add bank charges, currency exchange and international transfers. Amounts and taxable values depend on the transaction; do not assume every tax is calculated on the purchase price.",
        ] },
        { title: "After purchase", paragraphs: [
          "Budget for recurring property taxes, insurance, utilities, upkeep and repairs. An apartment may have building management fees and a repair reserve.",
          "If you live outside Japan, ask about appointing someone to manage the property and possible tax obligations when renting or selling it.",
        ] },
        { title: "A prudent budget", paragraphs: ["Obtain inspection and renovation estimates before buying and keep a contingency reserve. Check conditions and possible grants with the municipality: they are not automatic."] },
      ],
      sources: [
        { label: "Tokyo tax bureau: taxes by transaction (local example, Japanese)", url: links.taxes },
        { label: "National Tax Agency: tax information (English)", url: links.nationalTaxes },
      ],
      reviewed: true,
    },
    akiya: {
      title: "Akiya guide",
      intro: "Akiya means a vacant home; it is not an architectural type or a guarantee that a property is cheap or habitable.",
      sections: [
        { title: "What to inspect", paragraphs: [
          "Vacancy periods and conditions vary widely. Have an independent professional inspect the structure, roof, damp, termites, utilities, insulation and potential costs of clearing belongings.",
          "Check land rights, boundaries, access and whether renovation or rebuilding is feasible. Do not assume every plot can be rebuilt on.",
        ] },
        { title: "Risks and daily life", paragraphs: ["Consult official flood, landslide and other hazard maps; supplement them with local government information and a visit. Check transport, hospitals, internet and services."] },
        { title: "Maintenance and grants", paragraphs: ["A vacant home still needs care. Ask the municipality about local responsibilities and possible renovation grants; conditions, deadlines and availability change."] },
      ],
      sources: [
        { label: "MLIT: vacant home policies and resources (Japanese)", url: links.akiya },
        { label: "Official hazard map portal (Japanese)", url: links.hazards },
      ],
      reviewed: true,
    },
    living: {
      title: "Living in Japan",
      intro: "A place is more than a house: learn about the area and procedures before making long-term plans.",
      sections: [
        { title: "Residence and procedures", paragraphs: ["Research the visa or residence status appropriate for your circumstances and any relevant municipal procedures. Owning property does not replace these requirements."] },
        { title: "Services and transport", paragraphs: [
          "Check distances to shops, schools, health care and public transport, as well as actual service frequency. A car can be important in some rural areas.",
          "Investigate internet coverage, utilities, waste collection and local community rules.",
        ] },
        { title: "Climate and safety", paragraphs: ["Climate, snow, humidity and natural hazards vary greatly by region. Consult official maps, evacuation routes and municipal information."] },
      ],
      sources: [
        { label: "Immigration Services Agency: guide and resources for foreign residents", url: links.residents },
        { label: "Official hazard map portal (Japanese)", url: links.hazards },
      ],
      reviewed: true,
    },
    faq: {
      title: "Frequently asked questions and glossary",
      intro: "Some terms to help you start reading Japanese property listings.",
      sections: [
        { title: "Can I live in Japan just by buying a house?", paragraphs: ["Buying property does not in itself grant a visa or residence rights. Check the requirements for your situation with the immigration authority."] },
        { title: "What is an akiya?", paragraphs: ["A vacant home. It can be a house or another type of dwelling; condition and price vary."] },
        { title: "What do machiya and kominka mean?", paragraphs: ["Machiya usually refers to a traditional urban townhouse; kominka to a traditional Japanese house. These describe styles or traditions, not guarantees about a property's condition."] },
        { title: "What do LDK and DK mean?", paragraphs: ["These are floor-plan abbreviations: LDK combines living, dining and kitchen space; DK combines dining and kitchen space. A preceding number usually indicates additional rooms, but check the floor plan."] },
        { title: "What is the difference between building and land area?", paragraphs: ["Building area refers to the building; land area refers to the plot. Check official records and what each measurement includes."] },
      ],
      sources: [
        { label: "Immigration Services Agency: information for foreign residents", url: links.residents },
        { label: "MLIT: information on vacant homes (Japanese)", url: links.akiya },
      ],
      reviewed: true,
    },
    contact: {
      title: "Contact and help",
      intro: "We are preparing a channel for questions about the website and its homes.",
      sections: [
        { title: "Example email", paragraphs: ["ensonho@nihon.com", "This address is an example and is not confirmed or operational. Do not send personal information or enquiries to it; we will publish a real contact channel when available."] },
        { title: "In the meantime", paragraphs: ["Read the guides and official resources linked on this website. For legal, tax or technical decisions, consult qualified professionals."] },
      ],
    },
    about: {
      title: "About the project",
      intro: "Dream Japan is a place to discover Japanese homes and learn before taking the next step.",
      sections: [
        { title: "How the idea began", paragraphs: ["The personal story behind this project is still to be completed. This is where we will tell how the idea began and what we want to build."] },
        { title: "What you will find here", paragraphs: ["Published homes, resources to understand the buying process and information to learn more about life in Japan."] },
      ],
    },
  },
};
