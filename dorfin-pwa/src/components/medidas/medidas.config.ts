// ═══════════════════════════════════════════════════════════════
// medidas.config.ts — Fuente única de verdad del formulario
// antropométrico de DORFIN.
//
// TODO nuevo campo se añade UNA SOLA VEZ aquí y aparece
// automáticamente en CuerpoDorfinPage y SheetMedidas.
//
// Referencias científicas:
//   ISAK — Stewart et al. "International Standards for Anthropometric
//           Assessment." ISAK, 2011.
//   ACSM — "Guidelines for Exercise Testing and Prescription."
//           11ª ed. Wolters Kluwer, 2021.
//   Lohman — "Anthropometric Standardization Reference Manual."
//             Human Kinetics, 1988.
//   Heymsfield — Am J Clin Nutr 1982 (circunferencia de brazo)
//   Frisancho — "Anthropometric Standards." Univ. Michigan, 1990.
//   EWGSOP — Age Ageing 2010 (pantorrilla y sarcopenia)
// ═══════════════════════════════════════════════════════════════

// ── Tipo de ayuda contextual ──────────────────────────────────
export interface AyudaMedida {
  titulo: string
  queEs: string
  dondeExacto: string
  comoMedir: string
  respiracion: string
  erroresFrecuentes: string[]
  paraMusculosos?: string
}

// ── Tipo de campo individual ──────────────────────────────────
export interface CampoConfig {
  key: string
  label: string          // nombre visible en el formulario
  labelCorto?: string    // versión corta para espacios reducidos
  hint?: string          // hint breve bajo el label (SheetMedidas)
  unit: string
  ayuda?: AyudaMedida    // contenido del modal ⓘ
}

// ── Tipo de grupo ─────────────────────────────────────────────
export interface GrupoMedidas {
  id: string
  titulo: string
  subtitulo: string          // texto largo para CuerpoDorfinPage
  badge?: string             // badge corto para SheetMedidas
  colapsable?: boolean       // si puede ocultarse en el Sheet
  campos: CampoConfig[]
}

// ══════════════════════════════════════════════════════════════
// DICCIONARIO DE AYUDAS — contenido científico por campo
// ══════════════════════════════════════════════════════════════
export const AYUDAS: Record<string, AyudaMedida> = {
  cuello: {
    titulo: 'Cuello (circunferencia mínima)',
    queEs: 'La circunferencia mínima del cuello, medida inmediatamente inferior al cartílago tiroides (la "nuez"). Es una de las variables más importantes de la ecuación US Navy (Hodgdon & Beckett, 1986). Errores de ±1 cm generan variaciones de ~1.5% en el resultado final.',
    dondeExacto: 'Justo por debajo de la nuez (cartílago tiroides). En hombres es visible; en mujeres se palpa suavemente. La cinta debe quedar horizontal al suelo en los 360° alrededor del cuello.',
    comoMedir: 'Coloca la cinta métrica alrededor del cuello sin presionar ni dejar holgura. Debe contactar la piel uniformemente. Mide al milímetro más cercano. Mirada al frente en el plano de Frankfurt (línea imaginaria de oreja al suelo paralela al piso).',
    respiracion: 'Respiración normal. Sin control especial.',
    erroresFrecuentes: [
      'Medir sobre la nuez en lugar de por debajo (sobreestima en hombres hasta 2 cm)',
      'Cinta inclinada — no horizontal en todos los ángulos',
      'Comprimir el tejido blando con exceso de tensión de la cinta',
      'Cuello en extensión o flexión — debe estar neutro, mirando al frente',
    ],
    paraMusculosos: 'En personas con mucho desarrollo de trapecios, el cuello puede ser más ancho de lo habitual. Asegúrate de medir en el punto más estrecho, no en la base del cuello donde comienzan los trapecios.',
  },
  cintura: {
    titulo: 'Cintura mínima',
    queEs: 'La circunferencia mínima del tronco entre la última costilla y la cresta ilíaca. Según ISAK, es el punto más estrecho del abdomen. Es diferente al abdomen al nivel del ombligo. Suele quedar 1-4 cm por encima del ombligo dependiendo de la persona.',
    dondeExacto: 'En el punto más estrecho de tu tronco, entre el borde inferior de la última costilla y la parte superior de la cadera (cresta ilíaca). Para la mayoría de personas está justo encima del ombligo o ligeramente por encima.',
    comoMedir: 'De pie, pies juntos, brazos ligeramente separados para pasar la cinta. La cinta horizontal sin presionar. Observa desde el lado que esté nivelada.',
    respiracion: 'Al final de una espiración NORMAL — no forzada. El sujeto NO debe contraer el abdomen.',
    erroresFrecuentes: [
      'Medir durante la inspiración (puede añadir hasta 4 cm)',
      'Contraer el abdomen voluntariamente durante la medición',
      'Confundir con la medida del abdomen al ombligo — son puntos diferentes',
      'Cinta que sube o baja en la espalda — debe ser horizontal a 360°',
    ],
    paraMusculosos: 'En personas con alta masa muscular de espalda y oblicuos, la cintura mínima puede ser más difícil de identificar. Busca el punto de menor perímetro palpando suavemente las costillas y la cadera.',
  },
  abdomen: {
    titulo: 'Abdomen (al nivel del ombligo)',
    queEs: 'La circunferencia abdominal medida exactamente a la altura del ombligo. Esta medida es diferente a la cintura mínima y suele ser mayor, ya que el ombligo generalmente queda en la zona de mayor acumulación de grasa abdominal. Protocolo NHANES y ecuación YMCA (Golding et al. 1989).',
    dondeExacto: 'Exactamente a la altura del ombligo. No importa si ese punto es el más estrecho o no — siempre es al nivel del ombligo, pasando por la espalda a la misma altura.',
    comoMedir: 'Mismo procedimiento que la cintura: cinta horizontal, contacto uniforme sin presionar. La cinta pasa por el ombligo en el frente y a la misma altura en la espalda.',
    respiracion: 'Al final de una espiración normal. Sin contraer el abdomen.',
    erroresFrecuentes: [
      'Confundir con la cintura mínima — este punto siempre es el ombligo',
      'En personas con obesidad abdominal el ombligo puede estar más bajo de lo esperado — mide donde esté el ombligo real',
      'Medir con el abdomen contraído ("meter barriga")',
    ],
    paraMusculosos: 'En atletas con abdominales muy desarrollados, el perímetro al ombligo puede ser similar a la cintura mínima. Esto es completamente normal.',
  },
  cadera: {
    titulo: 'Cadera (circunferencia máxima)',
    queEs: 'La circunferencia máxima de la cadera y glúteos. Según ISAK, se mide en el punto de mayor proyección posterior de los glúteos. Es la variable que usa la ecuación US Navy para mujeres. Refleja tanto tejido adiposo glúteo-femoral como desarrollo muscular de glúteos.',
    dondeExacto: 'En el punto más ancho de los glúteos visto de lado. La cinta pasa por la protuberancia máxima de los glúteos en la parte trasera y por los trocánteres mayores (los huesos laterales de la cadera) en los costados.',
    comoMedir: 'De pie, pies juntos, peso distribuido. La cinta debe pasar horizontalmente. Usa un espejo o pide ayuda para verificar que está nivelada.',
    respiracion: 'No influye. Posición relajada normal.',
    erroresFrecuentes: [
      'Medir demasiado arriba, a la altura de la cresta ilíaca (que es más estrecho)',
      'Piernas separadas durante la medición (aumenta el perímetro artificialmente)',
      'Tensionar los glúteos — deben estar completamente relajados',
      'Ropa gruesa — medir sobre ropa ajustada o piel',
    ],
    paraMusculosos: 'En personas con glúteos muy desarrollados muscularmente, esta medida será mayor. El sistema tiene en cuenta que la cadera grande no siempre indica grasa.',
  },
  hombros: {
    titulo: 'Hombros (circunferencia máxima del deltoides)',
    queEs: 'La circunferencia máxima del hombro medida sobre la proyección máxima del músculo deltoides, con los brazos relajados. No es la circunferencia axilar. Según ISAK. Indica el desarrollo del deltoides y se usa en el Modelo DORFIN como corrector de masa muscular del tren superior.',
    dondeExacto: 'Sobre el punto más ancho de los hombros, a la altura de la mayor proyección lateral del deltoides (el músculo redondeado del hombro). La cinta pasa sobre ambos deltoídes y por la espalda a la misma altura.',
    comoMedir: 'De pie, brazos completamente relajados colgando a los lados. La cinta horizontal sobre los deltoídes.',
    respiracion: 'No influye significativamente.',
    erroresFrecuentes: [
      'Elevar o encoger los hombros durante la medición (muy frecuente)',
      'Confundir con la circunferencia axilar (que queda más abajo)',
      'Brazos ligeramente separados o adelantados respecto al cuerpo',
    ],
    paraMusculosos: 'En personas con deltoídes muy desarrollados, esta medida puede ser considerablemente mayor que la cintura, lo que el Modelo DORFIN interpreta como indicador de alta masa muscular.',
  },
  pecho: {
    titulo: 'Pecho (mesosternón, espiración normal)',
    queEs: 'La circunferencia torácica al nivel del mesosternón (unión del esternón con el apéndice xifoides), al final de una espiración normal. Protocolo ACSM/NSCA. Refleja la caja torácica y el desarrollo pectoral.',
    dondeExacto: 'A la altura del cuarto espacio intercostal / mesosternón. Aproximadamente donde termina el esternón antes de que empiece el abdomen. En hombres con pectorales desarrollados, queda a la altura de la parte más prominente del pecho.',
    comoMedir: 'Brazos ligeramente separados para pasar la cinta, luego completamente relajados al lado del cuerpo. La cinta pasa por la parte más prominente del pecho al frente y horizontalmente por la espalda.',
    respiracion: 'Al final de una espiración NORMAL — no forzada.',
    erroresFrecuentes: [
      'Medir durante la inspiración máxima (añade 5-8 cm)',
      'Medir demasiado arriba, sobre los pectorales superiores',
      'Cinta que baja por la espalda',
    ],
  },
  bicep_der: {
    titulo: 'Brazo derecho relajado (relaxed arm girth)',
    queEs: 'La circunferencia del brazo derecho con el músculo completamente relajado, en el punto medio entre el acromion (punta del hombro) y el olécranon (punta del codo). ISAK denomina esta medida "relaxed arm girth". Es la base para calcular el delta muscular cuando se combina con el brazo contraído. Ref: Heymsfield SB et al., Am J Clin Nutr 1982.',
    dondeExacto: 'En el punto medio entre la punta del hombro (acromion) y la punta del codo (olécranon). Puedes encontrar este punto midiendo la distancia entre ambos y dividiéndola por dos. Generalmente coincide con el punto de mayor grosor del bíceps cuando el brazo cuelga.',
    comoMedir: 'Brazo completamente relajado, colgando naturalmente al lado del cuerpo. No doblar el codo ni tensar el brazo. La cinta horizontal al suelo.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'Tensar el brazo inconscientemente durante la medición',
      'Doblar ligeramente el codo',
      'No encontrar el punto medio exacto acromion-olécranon',
      'Comprimir el tejido adiposo con tensión excesiva de la cinta',
    ],
    paraMusculosos: 'En personas con mucho desarrollo de bíceps, la diferencia entre relajado y contraído será mayor. Asegúrate de que el brazo esté totalmente relajado — si sientes el músculo tenso, relájate completamente antes de medir.',
  },
  bicep_izq: {
    titulo: 'Brazo izquierdo relajado (relaxed arm girth)',
    queEs: 'La circunferencia del brazo izquierdo con el músculo completamente relajado. Misma metodología que el brazo derecho. Se miden ambos porque en personas diestras el brazo dominante suele ser 1-2 cm mayor. El promedio de ambos se usa en los cálculos.',
    dondeExacto: 'Mismo punto que el brazo derecho: punto medio entre acromion y olécranon del brazo izquierdo.',
    comoMedir: 'Idéntico al brazo derecho. Brazo completamente relajado, colgando al lado del cuerpo.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'Mismos que el brazo derecho',
      'Asumir que ambos brazos son idénticos sin medirlos por separado',
    ],
  },
  brazo_contraido_der: {
    titulo: 'Brazo derecho contraído (flexed arm girth)',
    queEs: 'La circunferencia del brazo derecho con el bíceps en máxima contracción. ISAK denomina esta medida "flexed arm girth". El delta relajado-contraído es el mejor indicador de masa muscular del brazo disponible en antropometría de circunferencias sin pliegues cutáneos. Ref: Heymsfield SB et al. Am J Clin Nutr 1982; Martin AD et al. EJAP 1990.',
    dondeExacto: 'En el punto de mayor grosor del bíceps cuando está completamente contraído. Este punto puede ser ligeramente diferente al del brazo relajado.',
    comoMedir: 'Dobla el brazo a aproximadamente 90°. Contrae el bíceps al máximo ("haz músculo"). Mide en el punto de mayor prominencia. Mantén la contracción mientras mides.',
    respiracion: 'No influye. Mantén la contracción durante toda la medición.',
    erroresFrecuentes: [
      'No contraer al máximo — debe ser la contracción más fuerte posible',
      'Cambiar el ángulo del brazo durante la medición',
      'Medir en un punto diferente al de mayor grosor',
      'Liberar la contracción antes de terminar de medir',
    ],
    paraMusculosos: 'En personas con alta masa muscular, el delta puede ser 5-8 cm. Este valor indica que el sistema puede estar subestimando la masa muscular — es información valiosa para interpretar el resultado de % grasa.',
  },
  brazo_contraido_izq: {
    titulo: 'Brazo izquierdo contraído (flexed arm girth)',
    queEs: 'La circunferencia del brazo izquierdo con el bíceps en máxima contracción. Misma metodología que el brazo derecho contraído. Se miden ambos para calcular el delta muscular promedio.',
    dondeExacto: 'Punto de mayor grosor del bíceps izquierdo en máxima contracción.',
    comoMedir: 'Idéntico al brazo derecho contraído: brazo a ~90°, máxima contracción del bíceps.',
    respiracion: 'No influye.',
    erroresFrecuentes: ['Mismos que el brazo derecho contraído.'],
  },
  muslo_der: {
    titulo: 'Muslo derecho medial (mid-thigh girth)',
    queEs: 'La circunferencia del muslo derecho en su punto medio, denominado "muslo medial" o "mid-thigh" por ISAK. Es el mejor predictor de masa muscular del tren inferior en antropometría de circunferencias y también refleja la distribución de grasa femoral.',
    dondeExacto: 'En el punto medio entre el pliegue inguinal (la arruga donde el muslo se une al tronco, en la ingle) y el borde superior de la rótula (la parte más alta de la rodilla). Marca estos dos puntos y mide el punto medio entre ellos.',
    comoMedir: 'De pie, peso distribuido equitativamente, piernas ligeramente separadas (10-15 cm). La cinta horizontal al suelo.',
    respiracion: 'No influye significativamente.',
    erroresFrecuentes: [
      'Medir demasiado arriba, cerca de la ingle (muslo proximal — más tejido adiposo)',
      'Medir demasiado abajo, cerca de la rodilla',
      'Cargar el peso en una sola pierna (deforma la musculatura)',
    ],
    paraMusculosos: 'En atletas con cuádriceps muy desarrollados, el muslo puede ser considerablemente más grande. Esta medida ayuda al sistema a reconocer alta masa muscular del tren inferior.',
  },
  muslo_izq: {
    titulo: 'Muslo izquierdo medial (mid-thigh girth)',
    queEs: 'Misma metodología que el muslo derecho. El promedio de ambos muslos se usa en los cálculos. La diferencia entre muslos suele ser inferior a 1-2 cm en personas sin asimetría.',
    dondeExacto: 'Punto medio entre pliegue inguinal y borde superior de la rótula del muslo izquierdo.',
    comoMedir: 'Idéntico al muslo derecho.',
    respiracion: 'No influye.',
    erroresFrecuentes: ['Mismos que el muslo derecho.'],
  },
  pantorrilla_der: {
    titulo: 'Pantorrilla derecha (calf girth)',
    queEs: 'La circunferencia máxima de la pantorrilla (gastrocnemio + sóleo). Protocolo ISAK. Es un indicador de masa muscular del tren inferior. Una pantorrilla <31 cm en adultos es indicador de pérdida muscular (sarcopenia) según EWGSOP 2010.',
    dondeExacto: 'En el punto de mayor grosor de la pantorrilla, generalmente en el tercio superior-medio. Varía entre personas — busca el punto donde la pantorrilla es más gruesa.',
    comoMedir: 'De pie, peso distribuido, pierna relajada. La cinta horizontal.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'No encontrar el punto de máximo perímetro',
      'Ponerse en puntillas durante la medición (aumenta el perímetro)',
      'Cinta inclinada respecto a la horizontal',
    ],
  },
  pantorrilla_izq: {
    titulo: 'Pantorrilla izquierda (calf girth)',
    queEs: 'Misma metodología que la pantorrilla derecha. El promedio se usa en los cálculos.',
    dondeExacto: 'Punto de mayor grosor de la pantorrilla izquierda.',
    comoMedir: 'Idéntico a la pantorrilla derecha.',
    respiracion: 'No influye.',
    erroresFrecuentes: ['Mismos que la pantorrilla derecha.'],
  },
  antebrazo_der: {
    titulo: 'Antebrazo derecho (forearm girth)',
    queEs: 'La circunferencia máxima del antebrazo derecho en posición anatómica. El antebrazo tiene relativamente poco tejido adiposo subcutáneo, por lo que su circunferencia refleja principalmente masa muscular (flexores/extensores) y estructura ósea. Protocolo ISAK.',
    dondeExacto: 'En el punto de mayor circunferencia del antebrazo, generalmente en el tercio proximal (cerca del codo). Palma orientada hacia adelante (posición anatómica).',
    comoMedir: 'Brazo colgando relajado, palma hacia adelante. Cinta en el punto de mayor grosor.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'Medir con el puño cerrado (contrae los flexores del antebrazo)',
      'Medir con la palma hacia abajo',
    ],
  },
  antebrazo_izq: {
    titulo: 'Antebrazo izquierdo (forearm girth)',
    queEs: 'Misma metodología que el antebrazo derecho.',
    dondeExacto: 'Punto de mayor circunferencia del antebrazo izquierdo, palma hacia adelante.',
    comoMedir: 'Idéntico al antebrazo derecho.',
    respiracion: 'No influye.',
    erroresFrecuentes: ['Mismos que el antebrazo derecho.'],
  },
  muneca: {
    titulo: 'Muñeca (wrist girth)',
    queEs: 'La circunferencia de la muñeca inmediatamente proximal a los huesos del carpo. Es el indicador de tamaño del esqueleto (frame size) más utilizado en la literatura antropométrica (Frisancho, 1990). No indica masa muscular ni grasa — indica el tamaño óseo, que el sistema usa para contextualizar todas las demás medidas.',
    dondeExacto: 'Inmediatamente proximal a la articulación de la muñeca, justo donde terminan el radio y el cúbito antes de los huesos del carpo. Si palpas los dos huesos prominentes de la muñeca (apófisis estiloides del radio y del cúbito), la cinta va justo encima de ellos.',
    comoMedir: 'Muñeca relajada, mano ligeramente caída. La cinta sin presionar — solo contacto suave. Rango adulto normal: 13-22 cm.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'Medir sobre los huesos (apófisis estiloides) en lugar de proximal a ellos',
      'Comprimir la piel con tensión excesiva',
    ],
  },
  tobillo: {
    titulo: 'Tobillo (ankle girth)',
    queEs: 'La circunferencia mínima del tobillo, medida entre los dos maléolos (los huesos internos y externos del tobillo), en el punto más estrecho. Indica el tamaño del esqueleto inferior (frame size). Rango adulto normal: 18-32 cm.',
    dondeExacto: 'En el punto más estrecho entre el maléolo medial (hueso interno) y el maléolo lateral (hueso externo). Generalmente 2-4 cm por encima de los maléolos propiamente dichos.',
    comoMedir: 'De pie, peso en ambos pies. Cinta en el punto de menor circunferencia del tobillo.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'Medir sobre los maléolos (el punto más ancho, no el más estrecho)',
      'Estar en puntillas',
    ],
  },
  anchura_hombros: {
    titulo: 'Anchura biacromial (biacromial breadth)',
    queEs: 'La distancia entre los dos puntos acromiales (extremos laterales de la escápula-clavícula). Según ISAK, es un diámetro óseo que técnicamente requiere paquímetro. En ausencia de instrumento especializado se puede estimar con una regla rígida. Entra en el índice de proporcionalidad hombros-cadera y en el somatotipado Heath-Carter.',
    dondeExacto: 'Entre los dos puntos más externos de los hombros a nivel óseo (extremo de la clavícula/acromion). No es el punto más ancho del músculo deltoides.',
    comoMedir: 'IMPORTANTE: Esta medida requiere un instrumento rígido (regla, dos libros, o similar). Una cinta métrica flexible NO puede medir distancias lineales. Idealmente con ayuda de otra persona.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'Intentar medir con cinta métrica flexible (imposible para distancia lineal)',
      'Confundir el punto óseo con el punto muscular del deltoides',
      'Elevar los hombros durante la medición',
    ],
  },
  anchura_cadera: {
    titulo: 'Anchura biilíaca (biiliac breadth)',
    queEs: 'La distancia entre los dos puntos más externos de las crestas ilíacas. Junto con la anchura biacromial determina el ratio hombros/cadera, indicador de distribución corporal y estructura ósea. Protocolo ISAK.',
    dondeExacto: 'Entre los puntos más externos de las "aletas" de la cadera (crestas ilíacas) — los huesos que se palpan a los lados de la cintura al bajar la mano desde las costillas.',
    comoMedir: 'Requiere instrumento rígido. Con la persona de pie y relajada.',
    respiracion: 'No influye.',
    erroresFrecuentes: [
      'Confundir la cresta ilíaca con el trocánter mayor (más abajo)',
      'Medir con cinta flexible (no válido para distancias lineales)',
    ],
  },
  altura_sentado: {
    titulo: 'Altura sentado (sitting height)',
    queEs: 'La distancia desde el vértex (punto más alto de la cabeza) hasta la superficie de asiento, con el sujeto sentado erecto. Permite calcular el índice córmico (altura sentado / altura total), que indica la proporción tronco/piernas con variaciones étnicas documentadas. Afecta la interpretación del IMC según Gallagher et al. 2000.',
    dondeExacto: 'Desde la superficie de asiento (silla o banco plano y rígido) hasta el punto más alto de la cabeza en posición erecta.',
    comoMedir: 'Siéntate erecto (columna recta, sin apoyar la espalda). Mira al frente. Inspira y estira la columna al máximo. Usa una regla o libro apoyado en la cabeza y mide hasta la superficie del asiento. Requiere ayuda de otra persona.',
    respiracion: 'Inspiración profunda y sostenerla mientras se toma la medición (para elongar la columna al máximo).',
    erroresFrecuentes: [
      'No sentarse erecto — la espalda curvada reduce la medida',
      'Cuello en flexión durante la medida',
      'Usar una silla con cojín blando',
      'No inhalar antes de medir',
    ],
  },
}

// ══════════════════════════════════════════════════════════════
// GRUPOS DE MEDIDAS — fuente única de verdad
// Añade un campo aquí y aparece en ambas páginas automáticamente.
// ══════════════════════════════════════════════════════════════
export const GRUPOS_MEDIDAS: GrupoMedidas[] = [
  {
    id: 'obligatorias',
    titulo: 'Obligatorias',
    subtitulo: 'Sin estas 4 medidas no es posible calcular el porcentaje de grasa',
    badge: 'activan US Navy',
    colapsable: false,
    campos: [
      { key: 'cuello',  label: 'Cuello (mínimo)',         labelCorto: 'Cuello',  hint: 'Punto más estrecho, bajo la nuez', unit: 'cm', ayuda: AYUDAS.cuello  },
      { key: 'cintura', label: 'Cintura (mínima)',         labelCorto: 'Cintura', hint: 'Punto más estrecho del tronco',    unit: 'cm', ayuda: AYUDAS.cintura },
      { key: 'abdomen', label: 'Abdomen (nivel ombligo)',  labelCorto: 'Abdomen', hint: 'Exactamente al nivel del ombligo', unit: 'cm', ayuda: AYUDAS.abdomen },
      { key: 'cadera',  label: 'Cadera (máxima)',          labelCorto: 'Cadera',  hint: 'Punto más ancho de los glúteos',   unit: 'cm', ayuda: AYUDAS.cadera  },
    ],
  },
  {
    id: 'brazos',
    titulo: 'Brazo — relajado y contraído',
    subtitulo: 'El delta relajado-contraído indica masa muscular del brazo (Heymsfield et al. 1982)',
    badge: 'masa muscular',
    colapsable: false,
    campos: [
      { key: 'bicep_der',           label: 'Brazo der. relajado',  labelCorto: 'Brazo D relaj.', hint: 'Punto medio hombro-codo, relajado', unit: 'cm', ayuda: AYUDAS.bicep_der           },
      { key: 'bicep_izq',           label: 'Brazo izq. relajado',  labelCorto: 'Brazo I relaj.', hint: 'Punto medio hombro-codo, relajado', unit: 'cm', ayuda: AYUDAS.bicep_izq           },
      { key: 'brazo_contraido_der', label: 'Brazo der. contraído', labelCorto: 'Brazo D contr.', hint: 'Máxima contracción del bíceps',      unit: 'cm', ayuda: AYUDAS.brazo_contraido_der },
      { key: 'brazo_contraido_izq', label: 'Brazo izq. contraído', labelCorto: 'Brazo I contr.', hint: 'Máxima contracción del bíceps',      unit: 'cm', ayuda: AYUDAS.brazo_contraido_izq },
    ],
  },
  {
    id: 'torso',
    titulo: 'Circunferencias del torso',
    subtitulo: 'Mejoran la estimación del Modelo DORFIN para el tren superior',
    badge: 'mejoran precisión',
    colapsable: false,
    campos: [
      { key: 'hombros', label: 'Hombros (máx. deltoides)',  labelCorto: 'Hombros', hint: 'Mayor proyección del deltoides',    unit: 'cm', ayuda: AYUDAS.hombros },
      { key: 'pecho',   label: 'Pecho (espiración normal)', labelCorto: 'Pecho',   hint: 'Nivel mesosternón, espiración norm', unit: 'cm', ayuda: AYUDAS.pecho   },
    ],
  },
  {
    id: 'tren_inferior',
    titulo: 'Circunferencias del tren inferior',
    subtitulo: 'Indican masa muscular y distribución de grasa femoral',
    badge: 'mejoran precisión',
    colapsable: false,
    campos: [
      { key: 'muslo_der',       label: 'Muslo der. (medial)',   labelCorto: 'Muslo D',    hint: 'Punto medio ingle-rodilla',     unit: 'cm', ayuda: AYUDAS.muslo_der       },
      { key: 'muslo_izq',       label: 'Muslo izq. (medial)',   labelCorto: 'Muslo I',    hint: 'Punto medio ingle-rodilla',     unit: 'cm', ayuda: AYUDAS.muslo_izq       },
      { key: 'pantorrilla_der', label: 'Pantorrilla derecha',   labelCorto: 'Pant. D',    hint: 'Punto de mayor circunferencia', unit: 'cm', ayuda: AYUDAS.pantorrilla_der },
      { key: 'pantorrilla_izq', label: 'Pantorrilla izquierda', labelCorto: 'Pant. I',    hint: 'Punto de mayor circunferencia', unit: 'cm', ayuda: AYUDAS.pantorrilla_izq },
    ],
  },
  {
    id: 'distales',
    titulo: 'Circunferencias distales',
    subtitulo: 'Bajo tejido adiposo — buenos indicadores de masa muscular distal',
    badge: 'estructura muscular',
    colapsable: true,
    campos: [
      { key: 'antebrazo_der', label: 'Antebrazo derecho',   labelCorto: 'Antebrazo D', hint: 'Máxima circunferencia del antebrazo', unit: 'cm', ayuda: AYUDAS.antebrazo_der },
      { key: 'antebrazo_izq', label: 'Antebrazo izquierdo', labelCorto: 'Antebrazo I', hint: 'Máxima circunferencia del antebrazo', unit: 'cm', ayuda: AYUDAS.antebrazo_izq },
    ],
  },
  {
    id: 'frame',
    titulo: 'Estructura corporal (frame size)',
    subtitulo: 'Indican tamaño del esqueleto — contextualizan todas las demás medidas',
    badge: 'estructura corporal',
    colapsable: true,
    campos: [
      { key: 'muneca',  label: 'Muñeca',  labelCorto: 'Muñeca',  hint: 'Proximal a los huesos del carpo', unit: 'cm', ayuda: AYUDAS.muneca  },
      { key: 'tobillo', label: 'Tobillo', labelCorto: 'Tobillo', hint: 'Punto más estrecho del tobillo',   unit: 'cm', ayuda: AYUDAS.tobillo },
    ],
  },
  {
    id: 'cotas',
    titulo: 'Cotas anatómicas',
    subtitulo: 'Requieren instrumento rígido (regla o similar) — no válido con cinta flexible',
    badge: 'proporcionalidad',
    colapsable: true,
    campos: [
      { key: 'anchura_hombros', label: 'Anchura biacromial (hombros)', labelCorto: 'Anch. hombros', hint: 'Requiere regla rígida, no cinta', unit: 'cm', ayuda: AYUDAS.anchura_hombros },
      { key: 'anchura_cadera',  label: 'Anchura biilíaca (cadera)',    labelCorto: 'Anch. cadera',  hint: 'Requiere regla rígida, no cinta', unit: 'cm', ayuda: AYUDAS.anchura_cadera  },
      { key: 'altura_sentado',  label: 'Altura sentado (vértex)',      labelCorto: 'Alt. sentado',  hint: 'Desde asiento hasta cima cabeza', unit: 'cm', ayuda: AYUDAS.altura_sentado  },
    ],
  },
]

// Lista plana de todos los campos (retrocompatibilidad con código que la usaba)
export const MEDIDAS_TODAS: CampoConfig[] = GRUPOS_MEDIDAS.flatMap(g => g.campos)

// Conjunto de claves de campos obligatorios
export const CAMPOS_OBLIGATORIOS = new Set(
  GRUPOS_MEDIDAS.find(g => g.id === 'obligatorias')?.campos.map(c => c.key) ?? []
)