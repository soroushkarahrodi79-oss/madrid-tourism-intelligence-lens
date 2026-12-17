/* Guided Experience V2. Passive navigation reads the live app; it never edits a reading. */
(function (root) {
  const STORAGE_KEY = "madrid-lens-tutorial-v1"; // honour completed and dismissed V1 visits
  const VERSION = "1";
  const $ = (id) => document.getElementById(id);
  const visible = (el) => {
    if (!el || el.hidden || !el.isConnected) return false;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    if (s.display === "none" || s.visibility === "hidden" || r.width < 2 || r.height < 2) return false;
    if (el.closest('details:not([open])') && el.tagName !== 'SUMMARY') return false;
    return r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  };
  const target = (...ids) => ids.map((id) => $(id)).find(visible) || null;
  const rail = () => matchMedia('(max-width: 760px)').matches ? target('mobileLayersButton', 'layerRail') : target('layerRail', 'mobileLayersButton');
  const COPY = {
    en: { help:'Guided tour', helpAria:'Open guided tour', inviteTitle:'New to Lens?', inviteBody:'Explore Madrid through a study area, compare places, and check the evidence behind each reading. About a minute; continue into a specialist chapter whenever you wish.', start:'Start', later:'Not now', choose:'Choose a chapter', intro:'Discover Lens', spatial:'Spatial analysis', research:'Research Lab', evidence:'Evidence & reproducibility', back:'Previous', next:'Next', skip:'Explore independently', close:'Close guide', chapters:'Chapters', progress:'{chapter} · {n} of {total}', unavailable:'This control is not visible in the current layout. Your reading stays unchanged.', explore:'Explore independently', chapterAction:'Open Research Lab', researchMobileHint:'Open Layers to find this pilot.', doneTitle:'Now make your own reading', doneBody:'Explore a place, or follow a specialist chapter. The guide has not changed your study area or evidence.', restart:'Restart introduction' },
    es: { help:'Guía', helpAria:'Abrir recorrido guiado', inviteTitle:'¿Primera vez en Lens?', inviteBody:'Explora Madrid con una zona de estudio, compara lugares y comprueba la evidencia de cada lectura. Una introducción breve; continúa luego por un capítulo especializado.', start:'Empezar', later:'Ahora no', choose:'Elegir capítulo', intro:'Descubre Lens', spatial:'Análisis espacial', research:'Laboratorio de investigación', evidence:'Evidencia y reproducibilidad', back:'Anterior', next:'Siguiente', skip:'Explorar libremente', close:'Cerrar guía', chapters:'Capítulos', progress:'{chapter} · {n} de {total}', unavailable:'Este control no está visible en esta disposición. Tu lectura permanece intacta.', explore:'Explorar libremente', chapterAction:'Abrir laboratorio', researchMobileHint:'Abre Capas para encontrar este piloto.', doneTitle:'Ahora investiga por tu cuenta', doneBody:'Explora un lugar o sigue un capítulo especializado. La guía no ha modificado la zona de estudio ni la evidencia.', restart:'Reiniciar introducción' }
  };
  // Every target is a real control. A missing conditional surface gets an honest fallback.
  const STEPS = [
    {id:'welcome', chapter:'intro', geometry:true, target:()=>target('map'), en:['What happens around this place?','Define a Madrid study area and discover what available sources document about tourism, mobility and urban activity. Where visible, the highlighted shape is the active analytical Lens.'], es:['¿Qué ocurre alrededor de este lugar?','Delimita una zona de Madrid y descubre qué documentan las fuentes disponibles sobre turismo, movilidad y actividad urbana. Cuando está visible, la forma iluminada es la Lente analítica activa.']},
    {id:'search', chapter:'intro', target:()=>target('geoSearchToggle','geoSearchQuery'), en:['Find a place','Search by official name or code. Finding an official boundary locates a place; analysing it with the Lens is a separate, explicit action.'], es:['Encuentra un lugar','Busca por nombre o código oficial. Localizar un límite administrativo identifica el lugar; analizarlo con la Lente requiere una acción explícita.']},
    {id:'maptools', chapter:'intro', target:()=>target('mapNavigationToggle','mapNavigation'), en:['Choose how the map responds','Explore selects map evidence, Pan moves the view, and Move repositions the active circular Lens. Drawing and editing use their own geometry tools.'], es:['Controla el mapa','Explorar selecciona evidencia, Desplazar mueve la vista y Mover reubica la Lente circular activa. Dibujar y editar tienen herramientas geométricas propias.']},
    {id:'area', chapter:'intro', target:()=>target('radiusSlider','spatialToolsToggle','polygonDrawButton'), en:['Define your study area','Use an independent radius for each circular Lens, or draw a custom polygon. Official neighbourhoods, districts and planning areas remain distinct geographic boundaries.'], es:['Define tu zona de estudio','Ajusta el radio de cada Lente circular por separado o dibuja un polígono. Barrios, distritos y ámbitos de planeamiento conservan sus propios límites oficiales.']},
    {id:'layers', chapter:'intro', target:rail, en:['Read the layers','Switch among operational, register, observed, context and research sources. Each layer has its own date, coverage and interpretation limits.'], es:['Descubre las capas','Explora fuentes operativas, registros, observaciones, contexto e investigación. Cada capa tiene su propia fecha, cobertura y límites de interpretación.']},
    {id:'reading', chapter:'intro', target:()=>target('withinLensHead','modeQuestion','analysisPanel'), en:['Read the place','Counts describe the active geometry only where a source covers it. Check the denominator, scope and evidence notes before interpreting a difference.'], es:['Lee el lugar','Los recuentos describen la geometría activa sólo donde la fuente tiene cobertura. Comprueba el denominador, el alcance y las notas antes de interpretar una diferencia.']},
    {id:'compare', chapter:'intro', target:()=>target('modeCompareButton'), en:['Compare two places','Compare gives A and B independent centres, radii and, when drawn, polygon shapes. Compare a metric only when both sides have compatible coverage and units.'], es:['Compara dos lugares','Comparar ofrece a A y B centros, radios y, si se dibujan, polígonos independientes. Compara una métrica cuando ambos lados tengan cobertura y unidades compatibles.']},
    {id:'lab', chapter:'intro', target:rail, en:['Enter the Research Lab','Explore a modelled thermal pilot and bounded pedestrian-network studies. Each experiment states where it applies and what its results cannot establish.'], es:['Entra en el laboratorio','Explora un piloto térmico modelado y estudios acotados de red peatonal. Cada experimento indica dónde se aplica y qué no pueden demostrar sus resultados.']},
    {id:'verify', chapter:'intro', target:()=>target('scopeRailFreshness','analysisPanel'), en:['Verify your findings','Open Evidence & limits for provenance, dates and coverage. Share a reading or export its workspace; a later data edition may change the result.'], es:['Verifica tus hallazgos','Abre Evidencia y límites para consultar procedencia, fechas y cobertura. Comparte una lectura o exporta el espacio de trabajo; otra edición de datos puede cambiar el resultado.']},
    {id:'modes',chapter:'spatial',target:()=>target('modeNav'),en:['Choose the right scope','Place keeps Lens and official-area readings separate. Compare tests two compatible scopes. City presents municipality-wide context, not a Lens result.'],es:['Elige el alcance','Lugar separa lecturas de la Lente y del área oficial. Comparar contrasta dos alcances compatibles. Ciudad muestra contexto municipal, no un resultado de la Lente.']},
    {id:'shapes',chapter:'spatial',target:()=>target('spatialToolsToggle','polygonDrawButton'),en:['Ask what the boundary changes','Move or resize a circle, or draw and edit a polygon. A and B can use different shapes. Area-based densities need compatible denominators.'],es:['Pregunta qué cambia el límite','Mueve o amplía un círculo, o dibuja y edita un polígono. A y B pueden tener formas diferentes. Las densidades requieren denominadores compatibles.']},
    {id:'official',chapter:'spatial',target:()=>target('geoSearchToggle','geoSearchQuery'),en:['Compare official geography','Search neighbourhoods, districts and planning areas by official identity. Their published values describe those whole areas, not a nearby Lens.'],es:['Compara geografías oficiales','Busca barrios, distritos y ámbitos por identidad oficial. Sus valores publicados describen esas áreas completas, no una Lente cercana.']},
    {id:'bridge',chapter:'spatial',target:()=>target('modeCompareButton','comparisonBridge'),en:['Focus a comparable metric','In Compare, the Bridge and Decision Insight explain A against B; the radial halo offers supplementary map marks. Spatial sensitivity tests how a scenario window changes the comparison.'],es:['Enfoca una métrica comparable','En Comparar, Bridge y Decision Insight explican A frente a B; el halo radial añade marcas complementarias. La sensibilidad espacial prueba cómo cambia la comparación al variar la ventana.']},
    {id:'history',chapter:'spatial',target:()=>rail(),en:['Look back without shifting the data','PNOA and historical orthophotos offer dated visual reference. Changing the basemap does not change the date of analytical datasets or prove when a building changed.'],es:['Mira atrás sin cambiar los datos','PNOA y las ortofotos históricas ofrecen referencia visual fechada. Cambiar el mapa base no cambia la fecha de los datos analíticos ni demuestra cuándo cambió un edificio.']},
    {id:'command',chapter:'spatial',target:()=>target('nlCommandToggle','nlCommandFromFinder'),en:['Use a precise map command','Typed commands resolve supported actions through bounded rules. Voice input, where supported, transcribes a command; review it before execution. This is not an open-ended AI answer.'],es:['Usa una orden precisa','Los comandos escritos resuelven acciones admitidas mediante reglas acotadas. La voz, donde esté disponible, transcribe una orden; revísala antes de ejecutarla. No es una respuesta abierta de IA.']},
    {id:'thermal',chapter:'research',target:()=>firstVisible($('hatiFrameButton'), $('mobileLayersButton'), $('layerRail')),en:['Thermal pilot · modelled, dated','HATI presents SOLWEIG-derived UTCI samples for the Prado–Retiro–Atocha pilot on 21 August 2023, at 12:00, 15:00 and 18:00. Frame the pilot to inspect sampled locations; these are sampled model results, not live temperatures or a continuous heat surface.'],es:['Piloto térmico · modelado y fechado','HATI presenta muestras UTCI derivadas de SOLWEIG en Prado–Retiro–Atocha el 21 de agosto de 2023, a las 12:00, 15:00 y 18:00. Encuadra el piloto para ver las muestras; son resultados modelados en puntos muestreados, no temperaturas en directo ni una superficie térmica continua.']},
    {id:'gap',chapter:'research',availability:()=>!!document.querySelector('[data-net-ev="rail"]'),target:()=>firstVisible(document.querySelector('[data-net-ev="rail"]'), $('mobileLayersButton')),en:['Near in a straight line, also on foot?','Network Evidence compares straight-line and pedestrian-network access to basic sports facilities across five evaluated neighbourhoods at 300, 500 or 800 m. Sensitivity can change the result. Its unit and denominator are entrances, not residents; unevaluated areas are not zero-gap areas. A discrepancy alone does not prove a physical barrier.'],es:['Cerca en línea recta, ¿también caminando?','Network Evidence compara acceso en línea recta y por red peatonal a equipamientos deportivos básicos en cinco barrios evaluados a 300, 500 u 800 m. La sensibilidad puede cambiar el resultado. La unidad y el denominador son portales, no habitantes; un barrio no evaluado no tiene brecha cero. Una discrepancia no demuestra por sí sola una barrera física.']},
    {id:'reach',chapter:'research',availability:()=>!!document.querySelector('.reach-rail'),target:()=>firstVisible(document.querySelector('.reach-rail'), $('mobileLayersButton')),en:['How far can the network take you?','Walking Reach models OpenStreetMap walking-network distance from a chosen point within its San Isidro pilot (100–1000 m, in 50 m steps). Compare points where offered; distance is not travel time or a citywide routing promise.'],es:['¿Hasta dónde llega la red?','Walking Reach modela distancias por la red peatonal de OpenStreetMap desde un punto elegido dentro del piloto de San Isidro (100–1000 m, en pasos de 50 m). Compara puntos cuando esté disponible; distancia no equivale a tiempo ni a cobertura de toda la ciudad.']},
    {id:'context',chapter:'research',target:rail,en:['Separate research from context','Hospitality activity and pedestrian observations provide context alongside the pilots. Observed pedestrians are not necessarily tourists. Experimental coverage and model assumptions belong with each result.'],es:['Distingue investigación y contexto','La actividad hostelera y las observaciones peatonales aportan contexto junto a los pilotos. Los peatones observados no son necesariamente turistas. Consulta cobertura y supuestos de cada resultado.']},
    {id:'provenance',chapter:'evidence',target:()=>target('scopeRailFreshness','analysisPanel'),en:['Trace every number','Evidence & limits gives source, edition, reference date, geographic scope and coverage. A published zero differs from missing, held, disabled, unavailable or out of scope.'],es:['Rastrea cada cifra','Evidencia y límites indica fuente, edición, fecha de referencia, alcance y cobertura. Un cero publicado difiere de ausente, retenido, desactivado, no disponible o fuera de alcance.']},
    {id:'sources',chapter:'evidence',target:rail,en:['Read what a source records','Registers, tourism points, accommodation, BiciMAD, Metro, Cercanías, planning and pedestrian observations measure different things. A granted licence is not proof of completed construction.'],es:['Lee qué registra cada fuente','Registros, puntos turísticos, alojamiento, BiciMAD, Metro, Cercanías, planeamiento y observaciones peatonales miden cosas distintas. Una licencia concedida no demuestra obra terminada.']},
    {id:'questions',chapter:'evidence',target:()=>target('geoSearchToggle','geoSearchQuery'),en:['Ask a registered question','The place finder offers a fixed set of evidence questions. A supported answer can produce a separate evidence dossier; the guide never submits a question or creates an export.'],es:['Formula una pregunta registrada','El buscador ofrece un conjunto fijo de preguntas de evidencia. Una respuesta compatible puede generar un dosier independiente; la guía nunca envía preguntas ni crea exportaciones.']},
    {id:'sharing',chapter:'evidence',target:()=>target('scopeRailFreshness','analysisPanel'),en:['Share with its limits','The evidence drawer shares the current state and exports the workspace. A question dossier freezes one answer separately. Shared links can reopen against newer data editions.'],es:['Comparte con sus límites','El panel de evidencia comparte el estado actual y exporta el espacio de trabajo. Un dosier congela una respuesta por separado. Un enlace compartido puede abrirse con datos actualizados.']}
  ];
  const CHAPTERS = ['intro','spatial','research','evidence'];
  let state = {active:false,view:'step',chapter:'intro',steps:[],step:0,opener:null,frame:0,observer:null,mutation:null,invited:false,reveal:null,visual:null,motionFrame:0,motionToken:0,motionTarget:null,animateNext:false,stepId:null};
  const t = () => COPY[$('languageSelect')?.value === 'es' ? 'es' : 'en'];
  const safeRead = () => { try { return localStorage.getItem(STORAGE_KEY); } catch { return null; } };
  const safeWrite = (v) => { try { localStorage.setItem(STORAGE_KEY,v); } catch {} };
  const available = (chapter) => STEPS.filter((s)=>s.chapter===chapter && (!s.availability || s.availability()));
  const firstVisible = (...elements) => elements.find((element) => !!clipped(element)) || null;
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g,(x)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  function geographyPath() {
    try {
      if (typeof map === 'undefined' || typeof activeAnalysisGeometry !== 'function' || $('analysisPanel')?.dataset.mode === 'CITY') return null;
      const g = activeAnalysisGeometry(typeof active === 'string' ? active : 'A');
      if (!g) return null;
      const points = g.kind === 'POLYGON' ? g.ring : (()=>{
        if (!g.center || !Number.isFinite(g.radiusM)) return null;
        const lat = g.center.lat*Math.PI/180, lon = g.center.lon*Math.PI/180, d=g.radiusM/6371008.8;
        return Array.from({length:96},(_,i)=>{ const b=2*Math.PI*i/96; const y=Math.asin(Math.sin(lat)*Math.cos(d)+Math.cos(lat)*Math.sin(d)*Math.cos(b)); const x=lon+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(lat),Math.cos(d)-Math.sin(lat)*Math.sin(y)); return {lat:y*180/Math.PI,lon:x*180/Math.PI}; });
      })();
      if (!points || points.length<3) return null;
      const origin=$('map').getBoundingClientRect();
      const xy=points.map((p)=>{const q=map.latLngToContainerPoint([p.lat,p.lon]);return {x:q.x+origin.left,y:q.y+origin.top};});
      if (xy.some((p)=>!Number.isFinite(p.x)||!Number.isFinite(p.y))) return null;
      const bounds={left:Math.min(...xy.map(p=>p.x)),right:Math.max(...xy.map(p=>p.x)),top:Math.min(...xy.map(p=>p.y)),bottom:Math.max(...xy.map(p=>p.y))};
      if (bounds.right<0||bounds.left>innerWidth||bounds.bottom<0||bounds.top>innerHeight) return null;
      return {d:xy.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')+' Z',bounds};
    } catch { return null; }
  }
  function clipped(el) {
    if (!visible(el)) return null;
    const r=el.getBoundingClientRect();let left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);
    for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){const s=getComputedStyle(p),q=p.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(s.overflowX)){left=Math.max(left,q.left);right=Math.min(right,q.right);}if(/auto|scroll|hidden|clip/.test(s.overflowY)){top=Math.max(top,q.top);bottom=Math.min(bottom,q.bottom);}}
    return right>left&&bottom>top?{left,top,right,bottom}:null;
  }
  const MOTION_MS = 220;
  const reducedMotion = () => root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const step = () => state.steps[state.step] || null;

  function visualFor(current) {
    if (!current) return { type: 'none' };
    const geometry = current.geometry ? geographyPath() : null;
    if (geometry) return { type: 'geo', d: geometry.d, bounds: geometry.bounds };
    const rectangle = clipped(current.target?.());
    if (!rectangle) return { type: 'none' };
    const pad = 8;
    return {
      type: 'rect',
      x: rectangle.left - pad, y: rectangle.top - pad,
      width: rectangle.right - rectangle.left + pad * 2,
      height: rectangle.bottom - rectangle.top + pad * 2,
      bounds: rectangle
    };
  }

  function visualMarkup(visual, slot) {
    const maskId = `tutorialMask${slot}`;
    const hole = visual.type === 'geo'
      ? `<path d="${visual.d}" fill="black" stroke="black" stroke-width="10" stroke-linejoin="round"/>`
      : visual.type === 'rect'
        ? `<rect data-tutorial-hole x="${visual.x}" y="${visual.y}" width="${visual.width}" height="${visual.height}" rx="10" fill="black"/>`
        : '';
    const ring = visual.type === 'geo'
      ? `<path d="${visual.d}" fill="none" stroke="var(--chrome-focus-ring-color)" stroke-width="2"/>`
      : visual.type === 'rect'
        ? `<rect data-tutorial-ring x="${visual.x}" y="${visual.y}" width="${visual.width}" height="${visual.height}" rx="10" fill="none" stroke="var(--chrome-focus-ring-color)" stroke-width="2"/>`
        : '';
    return `<g data-tutorial-visual="${slot}"><defs><mask id="${maskId}"><rect width="100%" height="100%" fill="white"/>${hole}</mask></defs><rect width="100%" height="100%" fill="rgba(9,24,39,.63)" mask="url(#${maskId})"/>${ring}</g>`;
  }

  function cancelMotion() {
    if (state.motionFrame) root.cancelAnimationFrame(state.motionFrame);
    state.motionFrame = 0;
    state.motionToken++;
    state.motionTarget = null;
  }

  function drawVisual(svg, visual) {
    svg.innerHTML = visualMarkup(visual, 'current');
    state.visual = visual;
    state.motionTarget = null;
  }

  function animateRectangle(svg, from, to) {
    svg.innerHTML = visualMarkup(from, 'current');
    const hole = svg.querySelector('[data-tutorial-hole]');
    const ring = svg.querySelector('[data-tutorial-ring]');
    const started = root.performance.now();
    const token = state.motionToken;
    state.motionTarget = JSON.stringify(to);
    const tick = (now) => {
      if (token !== state.motionToken || !state.active) return;
      const p = Math.min(1, (now - started) / MOTION_MS);
      const eased = 1 - Math.pow(1 - p, 3);
      const current = { type: 'rect', bounds: to.bounds };
      for (const key of ['x', 'y', 'width', 'height']) {
        current[key] = from[key] + (to[key] - from[key]) * eased;
        hole.setAttribute(key, current[key]);
        ring.setAttribute(key, current[key]);
      }
      state.visual = current;
      if (p < 1) state.motionFrame = root.requestAnimationFrame(tick);
      else { state.motionFrame = 0; drawVisual(svg, to); }
    };
    state.motionFrame = root.requestAnimationFrame(tick);
  }

  function crossfadeVisual(svg, from, to) {
    svg.innerHTML = visualMarkup(from, 'previous') + visualMarkup(to, 'current');
    const previous = svg.querySelector('[data-tutorial-visual="previous"]');
    const current = svg.querySelector('[data-tutorial-visual="current"]');
    current.style.opacity = '0';
    const started = root.performance.now();
    const token = state.motionToken;
    state.motionTarget = JSON.stringify(to);
    const tick = (now) => {
      if (token !== state.motionToken || !state.active) return;
      const p = Math.min(1, (now - started) / MOTION_MS);
      const eased = p * p * (3 - 2 * p);
      previous.style.opacity = String(1 - eased);
      current.style.opacity = String(eased);
      if (p < 1) state.motionFrame = root.requestAnimationFrame(tick);
      else { state.motionFrame = 0; drawVisual(svg, to); }
    };
    state.motionFrame = root.requestAnimationFrame(tick);
  }

  function updateSpotlight(svg, visual) {
    svg.style.display = '';
    svg.setAttribute('viewBox', `0 0 ${innerWidth} ${innerHeight}`);
    const key = JSON.stringify(visual);
    if (state.motionFrame && state.motionTarget === key) return;
    const from = state.visual;
    const animate = state.animateNext && from && from.type !== 'none'
      && visual.type !== 'none' && !reducedMotion();
    state.animateNext = false;
    cancelMotion();
    if (!animate) drawVisual(svg, visual);
    else if (from.type === 'rect' && visual.type === 'rect') animateRectangle(svg, from, visual);
    else crossfadeVisual(svg, from, visual);
  }

  function positionSelector(guide) {
    guide.querySelectorAll('[data-chapter]').forEach(button => {
      button.querySelector('small').textContent = String(available(button.dataset.chapter).length);
    });
    const margin = 16;
    const viewport = root.visualViewport;
    const left = viewport?.offsetLeft || 0;
    const top = viewport?.offsetTop || 0;
    const width = viewport?.width || innerWidth;
    const height = viewport?.height || innerHeight;
    const clamp = (center, start, extent, size) =>
      Math.max(start + margin, Math.min(center, start + extent - size - margin));
    guide.style.left = `${clamp(left + (width - guide.offsetWidth) / 2, left, width, guide.offsetWidth)}px`;
    guide.style.top = `${clamp(top + (height - guide.offsetHeight) / 2, top, height, guide.offsetHeight)}px`;
  }

  function place() {
    state.frame = 0;
    if (!state.active) return;
    const guide = $('tutorialGuide');
    if (!guide) return;
    if (state.view === 'chapters') { positionSelector(guide); return; }
    const svg = $('tutorialSpotlight');
    if (!svg) return;
    const current = step();
    const target = current?.target?.();
    const visual = visualFor(current);
    guide.querySelector('.tutorial-mobile-hint').hidden = !(current?.chapter === 'research' && target?.id === 'mobileLayersButton');
    guide.querySelector('.tutorial-fallback').hidden = !current || visual.type !== 'none';
    updateSpotlight(svg, visual);
    const rect = visual.bounds;
    const mobile = innerWidth <= 760;
    guide.classList.toggle('tutorial-guide-mobile', mobile);
    if (mobile) {
      guide.style.left = '';
      guide.style.right = '';
      guide.style.top = '';
      guide.style.bottom = '';
      guide.classList.toggle('tutorial-sheet-top', !!rect && rect.top > innerHeight * .53);
      return;
    }
    const margin = 16, gap = 18, w = guide.offsetWidth, h = guide.offsetHeight;
    const options = rect ? [
      { x: rect.right + gap, y: rect.top, fit: innerWidth - rect.right - gap - w },
      { x: rect.left - gap - w, y: rect.top, fit: rect.left - gap - w },
      { x: rect.left, y: rect.bottom + gap, fit: innerHeight - rect.bottom - gap - h },
      { x: rect.left, y: rect.top - gap - h, fit: rect.top - gap - h }
    ] : [];
    const clampX = x => Math.max(margin, Math.min(innerWidth - w - margin, x));
    const clampY = y => Math.max(margin, Math.min(innerHeight - h - margin, y));
    const overlap = p => Math.max(0, Math.min(p.x + w, rect.right) - Math.max(p.x, rect.left))
      * Math.max(0, Math.min(p.y + h, rect.bottom) - Math.max(p.y, rect.top));
    const found = options.find(o => o.fit >= margin);
    const alternatives = rect ? options.map(o => ({ x: clampX(o.x), y: clampY(o.y) })) : [];
    const best = found ? { x: clampX(found.x), y: clampY(found.y) }
      : alternatives.sort((a, b) => overlap(a) - overlap(b))[0]
        || { x: innerWidth - w - margin, y: clampY((innerHeight - h) / 2) };
    guide.style.left = `${best.x}px`;
    guide.style.top = `${best.y}px`;
  }

  function schedule() {
    if (state.active && !state.frame) state.frame = root.requestAnimationFrame(place);
  }

  function restoreReveal() {
    const v = state.reveal;
    if (!v) return;
    state.reveal = null;
    if (v.rail && Math.abs(v.rail.scrollTop - v.after) < 3) v.rail.scrollTop = v.before;
    if (v.details?.open) {
      v.details.open = false;
      for (const d of v.previous) if (d.isConnected) d.open = true;
    }
  }

  function prepareStep(current) {
    if (!current || !['thermal', 'gap', 'reach'].includes(current.id) || innerWidth <= 760) return;
    const rail = $('layerRail');
    const details = document.querySelector('[data-rail-group="research"]');
    if (!rail || !details) return;
    const previous = [...document.querySelectorAll('details[name="rail"][open]')];
    const wasOpen = details.open;
    details.open = true;
    const el = current.id === 'thermal' ? $('hatiFrameButton')
      : current.id === 'gap' ? document.querySelector('[data-net-ev="rail"]')
        : document.querySelector('.reach-rail');
    const before = rail.scrollTop;
    if (el) {
      const rr = rail.getBoundingClientRect(), er = el.getBoundingClientRect();
      rail.scrollTop += er.top - rr.top - 100;
    }
    state.reveal = { rail, before, after: rail.scrollTop, details: wasOpen ? null : details, previous };
  }

  function clearGuide(removeOverlay = false) {
    restoreReveal();
    if (state.frame) root.cancelAnimationFrame(state.frame);
    state.frame = 0;
    state.observer?.disconnect();
    state.observer = null;
    state.mutation?.disconnect();
    state.mutation = null;
    $('tutorialGuide')?.remove();
    $('tutorialInvite')?.remove();
    if (removeOverlay) {
      cancelMotion();
      $('tutorialSpotlight')?.remove();
      state.visual = null;
    }
  }

  function finish(reason) {
    if (reason === 'complete') safeWrite(`${VERSION}:completed`);
    else if (safeRead() !== `${VERSION}:completed`) safeWrite(`${VERSION}:dismissed`);
    const opener = state.opener;
    state.active = false;
    state.invited = true;
    clearGuide(true);
    (opener?.isConnected ? opener : $('tutorialHelpButton'))?.focus({ preventScroll: true });
  }

  function chapter(ch) {
    state.chapter = ch;
    state.steps = available(ch); // Freeze identities for this visit; late modules join on re-entry.
    state.step = 0;
    state.view = 'step';
    render({ animate: false });
  }

  function render({ animate = true } = {}) {
    if (!state.active) return;
    const existing = $('tutorialSpotlight');
    clearGuide();
    state.view = 'step';
    const c = t();
    const lang = $('languageSelect')?.value === 'es' ? 'es' : 'en';
    const current = step();
    const done = !current;
    state.stepId = current?.id || null;
    prepareStep(current);
    const guide = document.createElement('section');
    guide.id = 'tutorialGuide';
    guide.className = 'tutorial-guide';
    guide.setAttribute('role', 'dialog');
    guide.setAttribute('aria-modal', 'false');
    guide.setAttribute('aria-labelledby', 'tutorialTitle');
    guide.tabIndex = -1;
    const title = done ? c.doneTitle : current[lang][0];
    const body = done ? c.doneBody : current[lang][1];
    const progress = done ? c.doneTitle : c.progress.replace('{chapter}', c[state.chapter])
      .replace('{n}', state.step + 1).replace('{total}', state.steps.length);
    guide.innerHTML = `<div class="tutorial-guide-top"><span class="tutorial-progress" role="status" aria-live="polite">${escapeHtml(progress)}</span><button type="button" class="tutorial-icon" data-tutorial-close aria-label="${escapeHtml(c.close)}">×</button></div><h2 id="tutorialTitle">${escapeHtml(title)}</h2><p>${escapeHtml(body)}</p><p class="tutorial-mobile-hint" hidden>${escapeHtml(c.researchMobileHint)}</p><p class="tutorial-fallback" hidden>${escapeHtml(c.unavailable)}</p><div class="tutorial-actions">${done ? `<button type="button" data-tutorial-finish>${escapeHtml(c.explore)}</button><button type="button" class="tutorial-quiet" data-tutorial-replay>${escapeHtml(c.restart)}</button><button type="button" class="tutorial-link" data-tutorial-chapters>${escapeHtml(c.chapters)}</button>` : `<button type="button" class="tutorial-quiet" data-tutorial-back ${state.step === 0 ? 'disabled' : ''}>${escapeHtml(c.back)}</button><button type="button" data-tutorial-next>${escapeHtml(c.next)}</button>${current.id === 'lab' ? `<button type="button" class="tutorial-link" data-tutorial-lab>${escapeHtml(c.chapterAction)}</button>` : ''}<button type="button" class="tutorial-link" data-tutorial-chapters>${escapeHtml(c.chapters)}</button><button type="button" class="tutorial-link" data-tutorial-skip>${escapeHtml(c.skip)}</button>`}</div>`;
    const svg = existing || document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'tutorialSpotlight';
    svg.setAttribute('aria-hidden', 'true');
    if (!svg.isConnected) document.body.append(svg);
    document.body.append(guide);
    const target = current?.target?.();
    guide.querySelector('.tutorial-mobile-hint').hidden = !(current?.chapter === 'research' && target?.id === 'mobileLayersButton');
    guide.querySelector('.tutorial-fallback').hidden = done || visualFor(current).type !== 'none';
    guide.querySelector('[data-tutorial-close]').onclick = () => finish('dismiss');
    guide.querySelector('[data-tutorial-finish]')?.addEventListener('click', () => finish('complete'));
    guide.querySelector('[data-tutorial-replay]')?.addEventListener('click', () => chapter('intro'));
    guide.querySelector('[data-tutorial-back]')?.addEventListener('click', () => { state.step--; render(); });
    guide.querySelector('[data-tutorial-next]')?.addEventListener('click', () => { state.step++; render(); });
    guide.querySelector('[data-tutorial-skip]')?.addEventListener('click', () => finish('dismiss'));
    guide.querySelector('[data-tutorial-lab]')?.addEventListener('click', () => chapter('research'));
    guide.querySelector('[data-tutorial-chapters]')?.addEventListener('click', showChapters);
    state.observer = new ResizeObserver(schedule);
    state.observer.observe(guide);
    if (target) state.observer.observe(target);
    if (current?.chapter === 'research' && $('layerRail')) {
      state.mutation = new MutationObserver(schedule);
      state.mutation.observe($('layerRail'), { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open'] });
    }
    state.animateNext = animate && !!existing;
    guide.focus({ preventScroll: true });
    schedule();
  }

  function showChapters() {
    if (!state.active) return;
    clearGuide();
    cancelMotion();
    state.view = 'chapters';
    state.visual = null;
    $('tutorialSpotlight')?.setAttribute('style', 'display:none');
    const c = t();
    const guide = document.createElement('section');
    guide.id = 'tutorialGuide';
    guide.className = 'tutorial-guide tutorial-chapters';
    guide.setAttribute('role', 'dialog');
    guide.setAttribute('aria-modal', 'false');
    guide.setAttribute('aria-labelledby', 'tutorialTitle');
    guide.tabIndex = -1;
    guide.innerHTML = `<div class="tutorial-guide-top"><span class="tutorial-progress">${escapeHtml(c.choose)}</span><button type="button" class="tutorial-icon" data-tutorial-close aria-label="${escapeHtml(c.close)}">×</button></div><h2 id="tutorialTitle">${escapeHtml(c.choose)}</h2><div class="tutorial-chapter-list">${CHAPTERS.map(ch => `<button type="button" data-chapter="${ch}"><span>${escapeHtml(c[ch])}</span><small>${available(ch).length}</small></button>`).join('')}</div><button type="button" class="tutorial-link" data-tutorial-skip>${escapeHtml(c.explore)}</button>`;
    document.body.append(guide);
    guide.querySelector('[data-tutorial-close]').onclick = () => finish('dismiss');
    guide.querySelector('[data-tutorial-skip]').onclick = () => finish('dismiss');
    guide.querySelectorAll('[data-chapter]').forEach(button => {
      button.onclick = () => chapter(button.dataset.chapter);
    });
    state.observer = new ResizeObserver(schedule);
    state.observer.observe(guide);
    if ($('layerRail')) {
      state.mutation = new MutationObserver(schedule);
      state.mutation.observe($('layerRail'), { subtree: true, childList: true });
    }
    guide.focus({ preventScroll: true });
    schedule();
  }

  function start(opener) {
    state.opener = opener || document.activeElement;
    state.active = true;
    state.invited = true;
    chapter('intro');
  }

  function invite() {
    if (state.active || state.invited || safeRead()) return;
    const c = t();
    const el = document.createElement('section');
    el.id = 'tutorialInvite';
    el.className = 'tutorial-invite';
    el.setAttribute('aria-label', c.inviteTitle);
    el.innerHTML = `<strong>${escapeHtml(c.inviteTitle)}</strong><p>${escapeHtml(c.inviteBody)}</p><div class="tutorial-actions"><button type="button" data-tutorial-start>${escapeHtml(c.start)}</button><button type="button" class="tutorial-quiet" data-tutorial-later>${escapeHtml(c.later)}</button></div>`;
    document.body.append(el);
    el.querySelector('[data-tutorial-start]').onclick = () => start(el.querySelector('[data-tutorial-start]'));
    el.querySelector('[data-tutorial-later]').onclick = () => finish('dismiss');
  }

  function init() {
    const help = $('tutorialHelpButton');
    if (!help) return;
    help.addEventListener('click', () => start(help));
    $('languageSelect')?.addEventListener('change', () => {
      help.setAttribute('aria-label', t().helpAria);
      if (state.active) {
        if (state.view === 'chapters') showChapters();
        else render({ animate: false });
      } else if ($('tutorialInvite')) {
        $('tutorialInvite').remove();
        invite();
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && (state.active || $('tutorialInvite'))) {
        event.preventDefault();
        finish('dismiss');
      }
    });
    root.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('click', schedule, true);
    root.visualViewport?.addEventListener('resize', schedule);
    root.visualViewport?.addEventListener('scroll', schedule);
    document.addEventListener('transitionend', schedule, true);
    document.addEventListener('toggle', schedule, true);
    const m = typeof map !== 'undefined' ? map : null;
    m?.on('move zoom resize', schedule);
    if (!safeRead() && !/(?:\?|&)(?:v=|haloRegressionTest=1)/.test(location.search)) {
      const ready = () => {
        if (state.invited || state.active) return;
        if (document.readyState === 'complete' && $('map')?.querySelector('.leaflet-pane') && $('analysisPanel')?.dataset.mode) invite();
        else requestAnimationFrame(ready);
      };
      requestAnimationFrame(ready);
    }
  }
  const api={STORAGE_KEY,VERSION,STEP_COUNT:9,COPY,STEPS,safeRead,safeWrite,isVisible:visible,targetFor:(i)=>STEPS[i]?.target?.()||null,currentStepId:()=>state.stepId,init,start,available,geographyPath};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;root.MadridLensTutorial=api;
  if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();}
})(typeof window!=='undefined'?window:globalThis);
