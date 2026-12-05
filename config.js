// ============================================================
//  CONFIGURACIÓN — lo único que tienes que tocar
// ============================================================

// 1) Pega aquí los datos de tu proyecto Supabase
//    (Project Settings → API: "Project URL" y la clave "anon public" o "publishable").
//    Ambas son públicas por diseño: la seguridad la dan las políticas de schema.sql.
export const SUPABASE_URL = 'https://lyixqycikvezbxxjprtr.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_NLjr7cUMi2sJdFnAAjCe0g_0qHq2AUy';

// 2) Quién puede encargarse de una tarea. La clave (anxo, mar) debe coincidir
//    con la columna "person" de la tabla members en schema.sql.
export const PEOPLE = {
  anxo:  { name: 'Anxo',    initial: 'A',   bg: '#fde68a', fg: '#78350f' },
  mar:   { name: 'Mar',     initial: 'M',   bg: '#f5d0fe', fg: '#86198f' },
  ambos: { name: 'Los dos', initial: 'A·M', bg: '#e0e7ff', fg: '#3730a3' }
};

// 3) Secciones y sus etiquetas. Puedes añadir, quitar o renombrar libremente.
//    Si renombras el "id" de una sección, actualiza también el check de schema.sql.
export const SECTIONS = [
  { id: 'familia', name: 'Familia', tags: ['Erea', 'Breo', 'Roy', 'Mar', 'Anxo', 'Familia'] },
  { id: 'casas',   name: 'Casas',   tags: ['Colmenar', 'Campello Xixona', 'Campello Generalitat', 'San Vicente', 'Anastasia', 'Ópera'] },
  { id: 'cole',    name: 'Cole',    tags: ['Erea', 'Breo', 'Roy'] },
  { id: 'papeleo', name: 'Papeleo', tags: ['Trámites', 'Seguros', 'Impuestos'] }
];

// 4) Colores de cada etiqueta: [fondo, texto]
export const TAG_COLORS = {
  Erea: ['#fce7f3', '#9d174d'], Breo: ['#dbeafe', '#1e40af'], Roy: ['#dcfce7', '#166534'],
  Mar: ['#fae8ff', '#86198f'], Anxo: ['#fef3c7', '#92400e'], Familia: ['#e0e7ff', '#3730a3'],
  Colmenar: ['#ffedd5', '#9a3412'], 'Campello Xixona': ['#cffafe', '#155e75'],
  'Campello Generalitat': ['#e0f2fe', '#075985'], 'San Vicente': ['#ecfccb', '#3f6212'],
  Anastasia: ['#f3e8ff', '#6b21a8'], 'Ópera': ['#fee2e2', '#991b1b'],
  'Trámites': ['#f1f5f9', '#334155'], Seguros: ['#ccfbf1', '#115e59'], Impuestos: ['#fef9c3', '#854d0e']
};

// 5) Cuántos días se siguen viendo las tareas hechas antes de ocultarse
export const DONE_VISIBLE_DAYS = 7;
