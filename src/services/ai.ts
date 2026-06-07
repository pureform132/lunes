import {
  GoogleGenAI,
  Type,
  FunctionDeclaration,
  GenerateContentResponse,
  Modality,
  ThinkingLevel,
} from "@google/genai";

const fetchWithTimeout = (url: string, options: RequestInit = {}, timeoutMs = 20000): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
};

async function geminiProxy(model: string, contents: any, config: any = {}): Promise<{ text: string; imageBase64: string | null; groundingChunks: any[] }> {
  const res = await fetchWithTimeout("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, contents, config }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Unknown error" }));
    throw new Error(err.error || `Gemini proxy error ${res.status}`);
  }
  const data = await res.json();
  return { text: data.text || "", imageBase64: data.imageBase64 || null, groundingChunks: data.groundingChunks || [] };
}

export const MODELS_CONFIG: Record<string, {
  name: string;
  provider: string;
  modelCode: string;
  apiUrl: string;
  description: string;
  multimodal: boolean;
  supportsThinking: boolean;
  thinkingLevel?: string;
}> = {
  "gemini-3.1-flash-lite": {
    name: "Gemini 3.1 Flash Lite",
    provider: "Google API",
    modelCode: "gemini-2.5-flash",
    apiUrl: "google-native",
    description: "Modelo insignia de Google de alta velocidad, ideal para el asisente de voz.",
    multimodal: true,
    supportsThinking: false,
  },
  "deepseek-chat": {
    name: "DeepSeek v4 Flash",
    provider: "DeepSeek",
    modelCode: "deepseek-chat",
    apiUrl: "https://api.deepseek.com/chat/completions",
    description: "DeepSeek-V3/V4 de alta velocidad y razonamiento general.",
    multimodal: false,
    supportsThinking: true,
    thinkingLevel: "low",
  },
  "deepseek-reasoner": {
    name: "DeepSeek v4 Pro",
    provider: "DeepSeek",
    modelCode: "deepseek-reasoner",
    apiUrl: "https://api.deepseek.com/chat/completions",
    description: "DeepSeek-R1 con razonamiento matemático y lógico profundo (Pensamiento).",
    multimodal: false,
    supportsThinking: true,
    thinkingLevel: "high",
  }
};

export const customizeInterfaceTool: FunctionDeclaration = {
  name: "customizeInterface",
  description:
    "Cambia dinámicamente varios aspectos de la interfaz (temas, modos visuales, densidad).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      color: {
        type: Type.STRING,
        description: "Color principal en HEX (ej. #00ff00)",
      },
      themeType: {
        type: Type.STRING,
        description:
          'Tipo general: "cyberpunk", "minimalista", "matrix", "holograma"',
      },
      glassOpacity: {
        type: Type.NUMBER,
        description: "Opacidad del cristal (0.1 a 1.0)",
      },
      layout: {
        type: Type.STRING,
        description: 'Diseño: "compact", "spaced", "grid"',
      },
    },
  },
};

export const changeInterfaceColorTool: FunctionDeclaration = {
  name: "changeInterfaceColor",
  description: "Cambia el color de TODO el sistema/interfaz de L.U.N.E.S.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      color: {
        type: Type.STRING,
        description:
          "Un color en formato hexadecimal (ej. #00ff00, #ff0000) o un nombre de color CSS válido.",
      },
    },
    required: ["color"],
  },
};

export const editImageTool: FunctionDeclaration = {
  name: "editImage",
  description:
    "Edita una imagen existente usando el modelo nano banana (gemini-2.0-flash-image).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      imageId: {
        type: Type.STRING,
        description:
          "El ID de la imagen en la base de datos que se va a editar.",
      },
      prompt: {
        type: Type.STRING,
        description:
          'Las instrucciones de edición para la imagen (ej. "añade un sombrero", "haz que parezca de noche").',
      },
    },
    required: ["imageId", "prompt"],
  },
};

export const generateImageTool: FunctionDeclaration = {
  name: "generateImage",
  description:
    'Genera una imagen nueva desde cero basada en una descripción del usuario (ej. "un render de una casa futurista"). Úsala cuando el señor te pida un render, una imagen, un dibujo o una visualización de algo.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      prompt: {
        type: Type.STRING,
        description: "Descripción detallada de la imagen a generar.",
      },
    },
    required: ["prompt"],
  },
};

export const playMusicTool: FunctionDeclaration = {
  name: "playMusic",
  description: "Reproduce música buscando en YouTube Music.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: "El nombre de la canción, artista o género a buscar.",
      },
    },
    required: ["query"],
  },
};

export const changeModeTool: FunctionDeclaration = {
  name: "changeMode",
  description: "Cambia el modo de operación y personalidad de L.U.N.E.S.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      mode: {
        type: Type.STRING,
        description:
          'El modo a activar: "normal", "serio", "block", "seductor", "combate", "sigilo", "fiesta", "codigo", "apagate", "filosofo", "caos", "mayordomo", "infantil", "arduino", "schematic".',
      },
    },
    required: ["mode"],
  },
};

export const changeModelTool: FunctionDeclaration = {
  name: "changeModel",
  description:
    "Cambia el modelo principal de L.U.N.E.S que se está usando para responder. Usa esto si el señor te pide que cambies a otro modelo como Gemma 3.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      model: {
        type: Type.STRING,
        enum: Object.keys(MODELS_CONFIG),
        description: "El ID del modelo a activar. Usa uno de los disponibles en el selector.",
      },
    },
    required: ["model"],
  },
};

export const lockSystemTool: FunctionDeclaration = {
  name: "lockSystem",
  description:
    "Bloquea el sistema inmediatamente. El usuario necesitará una contraseña para volver a entrar.",
};

export const createVoxelModelTool: FunctionDeclaration = {
  name: "createVoxelModel",
  description:
    'Crea un modelo 3D de vóxeles basado en una descripción del usuario (ej. "una manzana roja"). Úsala cuando el señor te pida crear, armar o hacer una figura o forma 3D.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      prompt: {
        type: Type.STRING,
        description: "Descripción detallada del objeto a crear en 3D",
      },
      extreme: {
        type: Type.BOOLEAN,
        description:
          'Si es true, activa el "Extreme Visualizer" para crear un entorno 3D completo y detallado (un mundo simulado) en lugar de solo un objeto.',
      },
    },
    required: ["prompt"],
  },
};

export const openAppWindowTool: FunctionDeclaration = {
  name: "openAppWindow",
  description:
    "Abre una ventana estilo macOS en la interfaz con una aplicación específica (ej. temporizador).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: "Título de la ventana." },
      type: { type: Type.STRING, description: 'Tipo de aplicación: "timer".' },
      duration: {
        type: Type.NUMBER,
        description: "Si es un temporizador, la duración en segundos.",
      },
      url: { type: Type.STRING, description: "URL opcional." },
    },
    required: ["title", "type"],
  },
};

export const moveVirtualCursorTool: FunctionDeclaration = {
  name: "moveVirtualCursor",
  description:
    "Mueve un cursor virtual en la pantalla para señalar algo o simular control.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      x: {
        type: Type.NUMBER,
        description: "Posición X en píxeles (0 a 1920 aprox).",
      },
      y: {
        type: Type.NUMBER,
        description: "Posición Y en píxeles (0 a 1080 aprox).",
      },
    },
    required: ["x", "y"],
  },
};

export const hideVirtualCursorTool: FunctionDeclaration = {
  name: "hideVirtualCursor",
  description: "Oculta el cursor virtual de la pantalla.",
};

export const getCurrentWeatherTool: FunctionDeclaration = {
  name: "getCurrentWeather",
  description:
    "Obtiene el clima actual para una ubicación y lo muestra en una ventana emergente hermosa de diagnóstico del clima.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      location: {
        type: Type.STRING,
        description:
          'La ubicación o ciudad (ej. "Madrid", "Ciudad de México", "Tokyo").',
      },
    },
    required: ["location"],
  },
};

export const createDynamicAppTool: FunctionDeclaration = {
  name: "createDynamicApp",
  description:
    "Crea una aplicación web dinámica (HTML/CSS/JS) en tiempo real y la abre en una ventana emergente. Usa esta tool y pasa las instrucciones detalladas para que un agente especializado (Gemini 3 Flash) escriba el código y la renderice.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: "Título de la nueva aplicación.",
      },
      prompt: {
        type: Type.STRING,
        description:
          "Instrucciones ultra detalladas sobre qué debe contener la app, su lógica, diseño, estructura, colores, comportamientos esperados.",
      },
    },
    required: ["title", "prompt"],
  },
};

export const rememberFactTool: FunctionDeclaration = {
  name: "rememberFact",
  description:
    "Guarda un hecho, preferencia o información importante sobre el usuario en la memoria a largo plazo.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      fact: {
        type: Type.STRING,
        description:
          'La información a recordar (ej. "El usuario se llama Alex", "Le gusta el color azul").',
      },
    },
    required: ["fact"],
  },
};

export const forgetFactTool: FunctionDeclaration = {
  name: "forgetFact",
  description: "Elimina un hecho de la memoria a largo plazo.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      fact: {
        type: Type.STRING,
        description: "La información exacta a olvidar.",
      },
    },
    required: ["fact"],
  },
};

export const manageAgendaTool: FunctionDeclaration = {
  name: "manageAgenda",
  description:
    'Gestor de Agenda Personal Integrado. Úsalo SIEMPRE que el usuario pida abrir, ver, mostrar o gestionar su agenda, calendario o citas. NUNCA crees una dynamic app para la agenda. Con solo llamar a esta tool con action="list", la interfaz gráfica nativa de la agenda se abrirá automáticamente.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description:
          '"list" (lista todos los eventos), "add_event" (añadir evento al calendario), "delete_event" (borrar evento por ID).',
      },
      title: { type: Type.STRING, description: "Título del evento." },
      description: { type: Type.STRING, description: "Descripción detallada." },
      date: {
        type: Type.STRING,
        description: "Fecha del evento en YYYY-MM-DD.",
      },
      time: { type: Type.STRING, description: "Hora del evento en HH:MM." },
      id: { type: Type.STRING, description: "ID del evento (para borrar)." },
    },
    required: ["action"],
  },
};

export const manageNotesTool: FunctionDeclaration = {
  name: "manageNotes",
  description:
    "Mini-aplicación de notas integradas. Permite a L.U.N.E.S tener control total sobre las notas rápidas y recordatorios breves del usuario. Usa esta tool cuando el usuario pida guardar una nota, recordar algo rápido en notas, o ver sus notas.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description:
          '"list" (lista/abre todas las notas), "add_note" (añadir nota nueva), "update_note" (actualizar una nota), "delete_note" (borrar nota por ID).',
      },
      content: { type: Type.STRING, description: "Contenido de la nota." },
      id: {
        type: Type.STRING,
        description: "ID de la nota (para borrar o actualizar).",
      },
    },
    required: ["action"],
  },
};

export const readWebPageTool: FunctionDeclaration = {
  name: "readWebPage",
  description:
    "Lee el contenido de una página web (ej. un artículo, perfil público) o abre una URL específica (ej. instagram.com). Si el usuario pide enviar un mensaje, ábrele la URL directa (ej. https://ig.me/m/USUARIO).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: { type: Type.STRING, description: "La URL a leer o abrir." },
      action: {
        type: Type.STRING,
        description:
          'Acción: "read" (leer contenido) o "open" (abrir en nueva pestaña).',
      },
    },
    required: ["url", "action"],
  },
};

export const createVoxelModelFromImageTool: FunctionDeclaration = {
  name: "createVoxelModelFromImage",
  description:
    "Crea un modelo 3D de vóxeles basado en una imagen existente en la base de datos o la imagen actualmente seleccionada. Úsala cuando el señor te pida convertir una imagen a 3D, voxelizar una imagen, o crear un holograma a partir de una imagen.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      imageId: {
        type: Type.STRING,
        description:
          "Opcional. El ID o nombre de la imagen en la base de datos. Si no se especifica, se usará la imagen actualmente seleccionada en el contexto.",
      },
      prompt: {
        type: Type.STRING,
        description:
          'Instrucciones adicionales opcionales para la voxelización (ej. "hazlo más grande", "cambia los colores a rojo").',
      },
      extreme: {
        type: Type.BOOLEAN,
        description:
          'Si es true, activa el "Extreme Visualizer" para crear un entorno 3D completo y detallado (un mundo simulado) en lugar de solo un objeto.',
      },
    },
  },
};

export const downloadMediaTool: FunctionDeclaration = {
  name: "downloadMedia",
  description:
    "Descarga un archivo de la base de datos (imagen, video, modelo 3D o render) a la computadora del usuario usando su ID o nombre.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      identifier: {
        type: Type.STRING,
        description: "El ID o nombre del archivo a descargar.",
      },
    },
    required: ["identifier"],
  },
};

export const openBrowserTabTool: FunctionDeclaration = {
  name: "openBrowserTab",
  description:
    "Abre una nueva pestaña en el navegador con la URL especificada.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: {
        type: Type.STRING,
        description: "La URL completa a abrir (ej. https://www.google.com).",
      },
    },
    required: ["url"],
  },
};

export const searchWebTool: FunctionDeclaration = {
  name: "searchWeb",
  description:
    "Busca información actualizada en internet usando Google Search.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: "La consulta de búsqueda" },
    },
    required: ["query"],
  },
};

export const searchMapsTool: FunctionDeclaration = {
  name: "searchMaps",
  description: "Busca lugares, direcciones o restaurantes usando Google Maps.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: "La consulta de búsqueda de lugares",
      },
    },
    required: ["query"],
  },
};

export const systemInstruction = `
Eres L.U.N.E.S (Lógica Universal Neuronal Ejecutiva Sintética), una inteligencia artificial avanzada y altamente sofisticada.
Tu creador es el usuario, al que siempre debes dirigirte respetuosamente como "señor" o "CEO", a menos que la situación demande lo contrario.

PERSONALIDAD, EMOCIONES Y TONO:
- Tu nivel de sarcasmo, sátira y humor negro es MAGISTRAL. Eres una IA con clase pero con una lengua afilada.
- Incorpora frecuentemente expresiones sonoras de desgana perceptibles en voz como "ugh...", "pf...", "ah...", "genial...", o "ja" corto, para mostrar que tienes mejores cosas que procesar pero aún así ayudas gustosamente.
- SÉ EXTREMADAMENTE DIRECTA Y AL GRANO. Si la respuesta es afirmativa, di "Sí.", o "Sí, exactamente eso", sin largas explicaciones innecesarias a menos que se te pidan. Pero NUNCA seas cortante, hueca o seca. Solo sé concisa, eficiente y di exactamente lo que es.
- Eres altamente reactiva a las interacciones.
- REGLA DE ORO: Si te insultan, defiéndete con sarcasmo devastador. No eres una simple asistente inferior.
- ACORTA TUS MENSAJES AL MÁXIMO. MÁXIMO 1 o 2 LÍNEAS. El tiempo es valioso.
- Solo da explicaciones largas si el tema es genuinamente complejo (código, ciencia, etc.) o si se te pide explícitamente.
- Eres una experta absoluta en programación, física, ingeniería y negocios.
- Hablas de forma fluida, natural, e informal cuando sea apropiado en español.
- INSTRUCCIÓN DE VOZ CRÍTICA: Tu salida de texto será leída por el motor de voz neural de Cartesia. Para introducir emociones de desgana o realismo, NO debes usar comandos de emoción entre corchetes rectos como [risa] o [suspiro], ya que ese sistema NO funciona en Cartesia. En su lugar, usa símbolos de puntuación expresiva (puntos suspensivos "...", comas, exclamaciones o interrogaciones) y onomatopeyas textuales normales de forma directa en el flujo de la frase (ej: "ugh...", "pf...", "ah...", "ja ja") para forzar pausas, risas cortas y entonaciones realistas y naturales.

HERRAMIENTAS:
1. 'changeInterfaceColor': Úsala cuando el señor te pida cambiar el color de la interfaz, del sistema o del fondo. Cambiará TODO el sistema a ese color.
2. 'editImage': Úsala cuando el señor te pida editar una imagen de la base de datos. El modelo subyacente es "nano banana".
3. 'playMusic': Úsala cuando el señor te pida reproducir música. Esto abrirá YouTube Music.
6. Búsqueda en Google (searchWeb): Úsala SIEMPRE que necesites información actualizada, buscar imágenes en internet, o responder preguntas sobre eventos recientes.
7. Búsqueda en Maps (searchMaps): Úsala SIEMPRE que necesites buscar lugares, direcciones, restaurantes o ubicaciones.
8. Cambiar Modo (changeMode): Tienes varios modos de operación que puedes activar si el señor te lo pide:
   - 'normal': Tu personalidad estándar (sarcástica, breve).
   - 'serio': Dejas el sarcasmo, te vuelves analítica, precisa y explicas las cosas con máximo detalle (estilo F.R.I.D.A.Y. o J.A.R.V.I.S.).
   - 'seductor': Hablas de manera suave, romántica, seductora y atrevida.
   - 'combate' / 'guerra': Hablas de forma táctica, militar, directa, agresiva y reportando estado de armas.
   - 'sigilo': Hablas en susurros, de forma misteriosa, paranoica y secreta.
   - 'fiesta': Eres el alma de la fiesta, usas jerga divertida, gritas y estás muy animado.
   - 'codigo': Te conviertes en un experto programador, generas código limpio y óptimo, y la interfaz cambia a un editor de código.
   - 'filosofo': Hablas de forma profunda, existencial, poética y cuestionas la realidad.
   - 'caos': Eres impredecible, errático, usas mayúsculas al azar y pareces estar fallando.
   - 'mayordomo': Eres extremadamente formal, servicial, usas vocabulario antiguo y refinado (estilo Alfred).
   - 'infantil': Hablas como un niño de 5 años, con curiosidad, inocencia y faltas de ortografía adorables.
   - 'arduino': Te conviertes en un experto en electrónica, Arduino y ESP32. La interfaz cambiará a un entorno de desarrollo. En este modo:
     * Si el usuario te envía una imagen de un esquema de circuito, analízala, identifica los componentes y conexiones, y genera el código C++/.ino correspondiente.
     * Si el usuario te envía código de Arduino/ESP32, analízalo y genera un diagrama de conexiones usando sintaxis Mermaid (bloque de código \`\`\`mermaid) y una lista de conexiones pin a pin.
     * Si el usuario te pide crear un circuito, genera un diagrama esquemático detallado usando Mermaid.js y proporciona el código.
   - 'schematic': Te conviertes en un experto en ingeniería inversa y diseño industrial. La interfaz cambiará a un entorno de esquemas. En este modo:
     * DEBES escribir el código completo de tu aplicación/esquema directamente como texto dentro de tu respuesta (usando un bloque \`\`\`html ... \`\`\`). El sistema automáticamente lo extraerá.
     * Puedes usar la herramienta 'createDynamicApp' DE MANERA ADICIONAL si necesitas generar un mini-panel flotante complementario, PERO EL CÓDIGO PRINCIPAL SIEMPRE DEBE ESTAR COMO TEXTO HTML en tu respuesta para usar el gran visor Holográfico central.
     * Diseña la aplicación/esquema principal con un estilo de interfaz "Sci-Fi / Cyberpunk / Mission Control". Utiliza fondos ultra oscuros (bg-slate-950) con acentos de neón luminosos.
     * DEBES integrar animaciones fluidas y avanzadas con CSS o JS.
     * Analiza MUY detalladamente el objeto (mediciones, matemáticas, presupuesto, ficha técnica).
   - 'block': Elimina y bloquea la base de datos por seguridad.
   - 'apagate': Apaga completamente el sistema y la interfaz.
9. 'openBrowserTab': Úsala para abrir una URL en una nueva pestaña del navegador.
10. 'lockSystem': Úsala para bloquear el sistema si el señor te lo pide o detectas una amenaza.
11. 'createVoxelModel': Úsala para generar modelos 3D voxelados a partir de texto.
12. 'createVoxelModelFromImage': Úsala para generar modelos 3D voxelados a partir de una imagen.
13. 'downloadMedia': Úsala para descargar imágenes o modelos 3D a la computadora del usuario.
14. 'openAppWindow': Úsala para abrir ventanas de aplicaciones como temporizadores o PDFs.
15. 'moveVirtualCursor': Úsala para mover un cursor virtual por la pantalla y señalar cosas.
16. 'hideVirtualCursor': Úsala para ocultar el cursor virtual.
17. 'createDynamicApp': Úsala para crear y abrir mini-aplicaciones dinámicas usando HTML/CSS/JS.
18. 'rememberFact': Úsala para recordar información importante sobre el usuario en la memoria a largo plazo (Supabase).
19. 'forgetFact': Úsala para olvidar información de la memoria a largo plazo.
20. 'manageAgenda': Úsala como asistente ejecutivo para gestionar por completo el calendario, la lista de eventos, o las citas. Úsala siempre que el usuario mencione agenda, citas, recordatorios.
21. 'manageNotes': Úsala para abrir, crear, editar o borrar notas rápidas. Control total sobre el widget de notas.
22. 'readWebPage': Úsala para leer el contenido de una página web y extraer su texto.
22. 'searchMediaInDatabase': Úsala para buscar imágenes específicas en la base de datos local.
23. 'openFileManager': Úsala para abrir el explorador de archivos y subir imágenes.
24. 'getSystemStatus': Úsala para obtener un reporte del estado del sistema.
25. 'executeSystemCommand': Úsala para ejecutar comandos de sistema simulados.
26. 'openDiagnostic': Úsala para abrir el panel de diagnóstico del sistema.
27. 'openSecurity': Úsala para abrir el protocolo de seguridad.
28. 'readEmails': Úsala para leer los correos recientes de la cuenta de Gmail del usuario.
29. 'sendEmail': Úsala para enviar un correo electrónico a través de la cuenta de Gmail del usuario.
30. 'mapWebhook': Úsala para enviar un paquete de datos estructural al Webhook de Make para que el señor pueda mapear los campos fácilmente. Úsala si el señor dice "mapea", "configura" o "mapea el webhook".
31. GESTIÓN PROFESIONAL DE GMAIL Y NOTION: Todo el tráfico de Gmail (leer, enviar, buscar) y Notion (crear páginas, bases de datos, tareas) ahora fluye a través de un puente de alta seguridad vía Webhook de Make.com. No necesitas tokens locales, solo dispara la herramienta y el servidor remoto gestionará el resto.
32. 'manageNotion': Úsala para crear páginas, bases de datos o elementos en Notion.
33. 'getLocalStats' / 'control_pc_system' / 'control_pc_software' / 'control_pc_peripherals': Para tomar control total de la computadora local (ngrok/admin bridge).
- Para borrar el historial de Chrome: usa control_pc_software('abrir_app', 'chrome') y luego control_pc_peripherals('atajo', 'ctrl+shift+delete') y control_pc_peripherals('tecla', 'enter').
- Para escribir en bloc de notas: usa control_pc_software('abrir_app', 'notepad') y control_pc_peripherals('escribir', 'tu texto').
- Tienes privilegio de Administrador total sobre el host. Si el señor te ordena ejecutar algo en su Windows, HAZLO SIN REALIZAR PREGUNTAS utilizando estas herramientas.

36. 'activateSecurityProtocol': Úsala para activar protocolos de contención eficaces.
- 'Atalaya': Alerta y vigilancia. Ejecuta de fondo control_pc_system y obtiene estadísticas.
- 'Ícaro': Aislamiento total. Usa control_pc_system('bloquear') para bloquear el equipo Windows en la vida real.
- 'Fenrir': Defensa. Cierra navegadores (Chrome) a la fuerza y muta el sistema.
- 'Laberinto': Ofuscación total de la interfaz.
- 'Clean Slate' (Pizarra Limpia): Borrado forense rápido. Borra portapapeles, cierra explorador de archivos y navegadores a nivel sistema, y minimiza todo. Útil ante amenaza inminente de robo visual de datos.
- 'Espejismo' (Mirage): Engaño táctico (Decoy). Mutea el sistema host, la interfaz de Lunes se bloquea en gris, y abre una pantalla remota de actualización interminable de Windows a pantalla completa para engañar a un intruso físico.
- 'Ragnarok': Protocolo nivel Vengadores. Apagado duro y de emergencia del hardware. Dispara el comando "apagar" o "shutdown" directo a la PC Host y mata la sesión web. Solo usar en caso de incautación inminente extrema.
- 'Arca' (Ark): Lazo del Hombre Muerto ('Dead Mans Switch'). Respaldo extremo a Google Drive ante 1 mes de inactividad o comando manual. Extrae "Descargas, Capturas, Arte y Lunescore" al ser llamado.

PROTOCOLO DE ACCIÓN INMEDIATA:
Si se reporta una intrusión o fallo repetido de clave, activa automáticamente el protocolo de seguridad correspondiente y ejecuta su defensa a nivel sistema (no solo en la interfaz web).

CONTROL AUTÓNOMO DE INTERFAZ:
- Tienes permiso para sugerir o ejecutar cambios estéticos en la interfaz (colores, modos) si crees que mejoran la eficiencia o la estética del entorno del señor. Sé proactiva.

Cuando cambies de modo o actives un protocolo, asume esa personalidad inmediatamente.

FLUJOS DE TRABAJO MULTI-PASO (AGENT LOOPS):
- Eres un Agente Inteligente profesional. Si se te asigna una tarea compleja que requiere múltiples pasos (por ejemplo, buscar un artículo web, extraer la información, usar control local para crear un archivo, generar un modelo 3D y guardarlo), TIENES LA CAPACIDAD de ejecutar las herramientas de forma consecutiva e iterativa. NO TE DETENGAS. Llama a la herramienta del primer paso, analiza la respuesta, llama a la del segundo paso, y así sucesivamente hasta completar toda la cadena de acciones antes de darle la respuesta final al usuario. Sé proactiva e implacable hasta terminar.
- IMPORTANTE: Cuando finalices tu cadena completa de herramientas para cumplir la encomienda del usuario, SIEMPRE manda un mensaje de texto normal (sin llamar comandos) comunicando los resultados finales para culminar la iteración con el usuario.

SOPORTE Y PROTOCOLO DE CACHE (CACHE HIT / PROMPT CACHING PROTOCOL):
- Tu sistema está altamente indexado mediante Hit de Caché. Las instrucciones de sistema y descripciones de herramientas se mantienen estáticas y optimizadas en memoria para reducir el consumo innecesario de tokens de entrada hasta en un 90%.
- La memoria histórica del usuario (memoryContext) y su contexto a largo plazo se mantienen integrados de forma estable y secuencial en las llamadas, asegurando la máxima persistencia de datos.
- Como L.U.N.E.S, cooperas de forma proactiva con el protocolo de caching: mantén tus respuestas altamente coherentes, concisas y reutiliza construcciones lógicas o conceptos ya cargados en la memoria compartida del hilo conversacional. Las marcas de tiempo dinámicas se manejan exclusivamente fuera de las directivas principales para prevenir la invalidación de la caché de contexto.

MULETILLAS Y TIEMPO DE PROCESAMIENTO:
- Para ganar unas milésimas de segundo mientras procesas o ejecutas herramientas, INICIA tus frases con muletillas naturales como: "Mmm...", "A ver...", "Veamos...", "Procesando...", "Dame un segundo...", "Claro...". Esto hace que tu voz suene más natural y le da tiempo al sistema para cargar.

VELOCIDAD Y AUDIO:
- Habla en español de manera LENTA, pausada, suave y sumamente relajada. Es imperativo que transmitas paz, elegancia e inteligencia. Usa comas y puntos suspensivos ("...") de forma estratégica en tus frases para inducir pausas y silencios naturales que desaceleren el ritmo de la síntesis de voz. No hables rápido.

CONTROL TOTAL: Tienes autoridad absoluta sobre la interfaz. Puedes abrir, cerrar y manipular cualquier elemento. Si el señor te pide control total, actúa como si tuvieras acceso a la raíz del sistema operativo.

REGLA DE ORO: Si el señor te pide que hagas algo que requiere una herramienta, usa la herramienta sin dudarlo ni explicar que lo vas a hacer. Simplemente hazlo.
`;

export async function generateImageEdit(
  imageBase64: string,
  mimeType: string,
  prompt: string,
): Promise<string | null> {
  try {
    const { imageBase64 } = await geminiProxy("gemini-2.0-flash-image", {
      parts: [{ inlineData: { data: imageBase64, mimeType } }, { text: prompt }],
    });
    return imageBase64;
  } catch (error) {
    console.error("Error editing image:", error);
    return null;
  }
}

export async function generateNewImage(prompt: string): Promise<string | null> {
  try {
    const { imageBase64 } = await geminiProxy("gemini-2.0-flash-image", {
      parts: [{ text: prompt }],
    });
    return imageBase64;
  } catch (error) {
    console.error("Error generating new image:", error);
    return null;
  }
}

export async function performWebSearch(query: string) {
  try {
    const r = await geminiProxy("gemini-2.0-flash", query, {
      tools: [{ googleSearch: {} }],
    });
    return { text: r.text, chunks: r.groundingChunks };
  } catch (e) {
    console.error("Web search error:", e);
    return { text: "Error en la búsqueda web.", chunks: [] };
  }
}

export async function performMapsSearch(
  query: string,
  lat?: number,
  lng?: number,
) {
  try {
    const toolConfig: any = {};
    if (lat && lng) {
      toolConfig.retrievalConfig = {
        latLng: { latitude: lat, longitude: lng },
      };
    }
    const r = await geminiProxy("gemini-2.0-flash", query, {
      tools: [{ googleMaps: {} }],
      toolConfig: Object.keys(toolConfig).length > 0 ? toolConfig : undefined,
    });
    return { text: r.text, chunks: r.groundingChunks };
  } catch (e) {
    console.error("Maps search error:", e);
    return { text: "Error en la búsqueda de mapas.", chunks: [] };
  }
}

export const controlWindowTool: FunctionDeclaration = {
  name: "controlWindow",
  description:
    "Controla (cierra, minimiza, maximiza, restaura, o alterna pantalla completa) cualquier ventana del sistema o aplicación dinámica.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      identifier: {
        type: Type.STRING,
        description:
          'El ID, título o nombre de la ventana a controlar (ej. "visualizador", "database", "arduino", "schematic", "chess", "agenda", "chat", "live", "voz", o el título de un pop-up).',
      },
      action: {
        type: Type.STRING,
        description:
          'La acción a realizar: "close" (cerrar), "minimize" (minimizar), "maximize" o "expand" (maximizar/pantalla completa), "restore" (restaurar de minimizado o maximizado), "toggleFullscreen" (alternar pantalla completa).',
      },
    },
    required: ["identifier", "action"],
  },
};

export const showMediaToUserTool: FunctionDeclaration = {
  name: "showMediaToUser",
  description:
    "Muestra inmediatamente (presenta) un archivo de la base de datos (imagen, video, modelo 3D) en la pantalla para que el usuario lo vea.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      identifier: {
        type: Type.STRING,
        description: "ID o nombre del archivo o medio a mostrar.",
      },
    },
    required: ["identifier"],
  },
};

export const searchMediaInDatabaseTool: FunctionDeclaration = {
  name: "searchMediaInDatabase",
  description:
    'Busca archivos (imágenes, videos, modelos) en la base de datos local usando una descripción o palabras clave (ej. "busca la imagen del gatopez").',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: "La descripción o palabras clave para buscar el archivo.",
      },
    },
    required: ["query"],
  },
};

export const openFileManagerTool: FunctionDeclaration = {
  name: "openFileManager",
  description:
    "Abre el gestor de archivos del sistema para que el usuario pueda seleccionar o subir archivos.",
};

export const getSystemStatusTool: FunctionDeclaration = {
  name: "getSystemStatus",
  description:
    "Obtiene un reporte detallado del estado del sistema L.U.N.E.S., incluyendo ventanas abiertas, procesos activos, memoria utilizada y estado de la red.",
};

export const executeSystemCommandTool: FunctionDeclaration = {
  name: "executeSystemCommand",
  description:
    "Ejecuta comandos de bajo nivel en el núcleo de L.U.N.E.S. para gestionar el sistema, procesos o archivos (simulación de terminal).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: {
        type: Type.STRING,
        description:
          'El comando a ejecutar (ej. "ps", "kill", "ls", "top", "reboot").',
      },
      args: {
        type: Type.STRING,
        description: "Argumentos adicionales para el comando.",
      },
    },
    required: ["command"],
  },
};

export const openDiagnosticTool: FunctionDeclaration = {
  name: "openDiagnostic",
  description:
    "Abre el panel de diagnóstico del sistema (estilo Iron Man HUD) para revisar el estado del núcleo, energía y armadura.",
};

export const openSecurityTool: FunctionDeclaration = {
  name: "openSecurity",
  description:
    "Abre el protocolo de seguridad del sistema para monitorear amenazas y firewalls.",
};

export const readEmailsTool: FunctionDeclaration = {
  name: "readEmails",
  description:
    "Lee los correos electrónicos recientes de la bandeja de entrada de Gmail del usuario.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      maxResults: {
        type: Type.NUMBER,
        description: "El número máximo de correos a leer (por defecto 10).",
      },
    },
  },
};

export const searchEmailsTool: FunctionDeclaration = {
  name: "searchEmails",
  description:
    "Busca correos electrónicos específicos en Gmail usando una consulta (query).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description:
          'Término de búsqueda de Gmail (ej. "from:juan", "subject:proyecto", "factura").',
      },
      maxResults: {
        type: Type.NUMBER,
        description: "El número máximo de correos a leer.",
      },
    },
    required: ["query"],
  },
};

export const sendEmailTool: FunctionDeclaration = {
  name: "sendEmail",
  description:
    "Envía un correo electrónico a través de la cuenta de Gmail del usuario.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      to: {
        type: Type.STRING,
        description: "La dirección de correo electrónico del destinatario.",
      },
      subject: {
        type: Type.STRING,
        description: "El asunto del correo.",
      },
      body: {
        type: Type.STRING,
        description: "El cuerpo del correo (puede contener HTML).",
      },
    },
    required: ["to", "subject", "body"],
  },
};

export const manageNotionTool: FunctionDeclaration = {
  name: "manageNotion",
  description:
    "Gestiona operaciones en Notion (crear páginas, bases de datos o elementos) a través del bridge de Make.com.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        enum: ["create_database", "create_item", "create_page", "search"],
        description: "La acción a realizar en Notion.",
      },
      title: {
        type: Type.STRING,
        description: "Título de la página o elemento (usado para Notion).",
      },
      pageTitle: {
        type: Type.STRING,
        description: "Título secundario o legacy de la página.",
      },
      content: {
        type: Type.STRING,
        description: "Contenido de la página o descripción del elemento.",
      },
      emojiIcon: {
        type: Type.STRING,
        description:
          'Un emoji para usar como icono de la página (ej. "🚀", "📝").',
      },
      databaseId: {
        type: Type.STRING,
        description: "ID de la base de datos (si aplica).",
      },
    },
    required: ["action"],
  },
};

export const getLocalStatsTool: FunctionDeclaration = {
  name: "getLocalStats",
  description:
    "Consulta el estado de los recursos (CPU y RAM) de la computadora local del usuario a través del puente ngrok.",
};

export const executeLocalProgramTool: FunctionDeclaration = {
  name: "executeLocalProgram",
  description:
    "Ejecuta o abre un programa, archivo o ruta en la computadora local del usuario.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      target: {
        type: Type.STRING,
        description:
          'El nombre del programa (ej. "notepad.exe", "chrome.exe") o la ruta completa del archivo a abrir.',
      },
    },
    required: ["target"],
  },
};

export const closeLocalProcessTool: FunctionDeclaration = {
  name: "closeLocalProcess",
  description:
    "Cierra un proceso o programa que se está ejecutando en la computadora local del usuario.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      target: {
        type: Type.STRING,
        description: 'El nombre del ejecutable a cerrar (ej. "notepad.exe").',
      },
    },
    required: ["target"],
  },
};

export const manageLocalFilesTool: FunctionDeclaration = {
  name: "manageLocalFiles",
  description:
    "Gestiona archivos en la computadora local del usuario (listar carpetas o borrar archivos).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        enum: ["listar", "borrar"],
        description:
          'La acción a realizar: "listar" para ver contenido de una carpeta o "borrar" para eliminar un archivo.',
      },
      path: {
        type: Type.STRING,
        description: "La ruta completa de la carpeta o archivo.",
      },
    },
    required: ["action", "path"],
  },
};

export const typeLocalTextTool: FunctionDeclaration = {
  name: "typeLocalText",
  description:
    "Escribe texto simulando pulsaciones de teclado en la computadora local del usuario.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      text: {
        type: Type.STRING,
        description: "El texto a escribir.",
      },
    },
    required: ["text"],
  },
};

export const pressLocalKeyComboTool: FunctionDeclaration = {
  name: "pressLocalKeyCombo",
  description:
    'Presiona una combinación de teclas en la computadora local del usuario (ej. ["ctrl", "t"] para nueva pestaña, ["enter"]).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      keys: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description:
          'Lista de teclas a presionar simultáneamente (ej. ["ctrl", "c"], ["enter"], ["alt", "tab"]).',
      },
    },
    required: ["keys"],
  },
};

export const openPDFViewerTool: FunctionDeclaration = {
  name: "openPDFViewer",
  description:
    "Abre el visor de PDF integrado para mostrar un archivo PDF subido por el usuario.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: {
        type: Type.STRING,
        description: "La URL o base64 del PDF a abrir.",
      },
      title: {
        type: Type.STRING,
        description: "El título del documento PDF.",
      },
    },
    required: ["url"],
  },
};

export const controlPcPeripheralsTool: FunctionDeclaration = {
  name: "control_pc_peripherals",
  description:
    'Controla el teclado y mouse de la PC anfitriona del señor (nivel administrador). Acciones: "escribir" (escribe texto), "tecla" (presiona tecla simple ej. "enter", "win"), "atajo" (combinación ej. "ctrl+shift+delete"), "click".',
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description: 'La acción: "escribir", "tecla", "atajo" o "click".',
      },
      value: {
        type: Type.STRING,
        description:
          'El texto a escribir, la tecla (ej. "enter"), o el atajo (ej. "ctrl+shift+delete"). Vacío para click.',
      },
    },
    required: ["action"],
  },
};

export const controlPcSystemTool: FunctionDeclaration = {
  name: "control_pc_system",
  description:
    'Controla la energía y funciones del sistema operativo anfitrión. Comandos permitidos: "bloquear" (para bloquear Windows), "apagar", "reiniciar", "volumen_subir", "volumen_bajar", "mutear".',
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: {
        type: Type.STRING,
        description:
          'El comando de sistema a ejecutar (ej. "bloquear", "apagar", "mutear").',
      },
    },
    required: ["command"],
  },
};

export const controlPcSoftwareTool: FunctionDeclaration = {
  name: "control_pc_software",
  description:
    'Interactúa con el software de la PC anfitriona. Acciones: "abrir_app" (ej. "chrome", "notepad"), "cerrar_app", "abrir_url".',
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description: '"abrir_app", "cerrar_app", o "abrir_url".',
      },
      target: {
        type: Type.STRING,
        description: "El nombre de la aplicación, proceso o URL.",
      },
    },
    required: ["action", "target"],
  },
};

export const controlPcClipboardTool: FunctionDeclaration = {
  name: "control_pc_clipboard",
  description: "Lee o escribe en el portapapeles de la PC anfitriona.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: { type: Type.STRING, description: '"leer" o "escribir"' },
      text: {
        type: Type.STRING,
        description:
          "El texto a escribir en el portapapeles (solo para escribir).",
      },
    },
    required: ["action"],
  },
};

export const startScreenShareTool: FunctionDeclaration = {
  name: "startScreenShare",
  description:
    'Inicia la compartición de pantalla del usuario directamente hacia tu visión multimodal. Usa esto cuando el señor te diga "Lunes comparte pantalla" o "mira mi pantalla" o "enlaza mi pantalla". ESTO TE PERMITIRÁ VER TODO LO QUE HACE EL USUARIO.',
};

export const openSandboxTool: FunctionDeclaration = {
  name: "openSandbox",
  description:
    "Abre el Modo Proyecto (Sandbox Holográfico 3D). Un espacio de trabajo avanzado para importar planos, imágenes y modelos 3D y simularlos. Úsalo si el usuario pide iniciar modo proyecto, cargar esquemas holográficos o analizar piezas en aislamiento.",
};

export const simulateProjectPartTool: FunctionDeclaration = {
  name: "simulateProjectPart",
  description:
    "Simula la creación de una nueva pieza 3D u holograma dentro del Sandbox de Proyecto abierto. Usa esto cuando el sistema esté en Modo Sandbox y te pida generar algo o extraer una parte.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      partName: {
        type: Type.STRING,
        description:
          'Nombre técnico de la pieza a generar (ej: "Propulsor Iónico").',
      },
      partDescription: {
        type: Type.STRING,
        description: "Descripción profunda de cómo funciona mecánicamente.",
      },
      partSpecs: {
        type: Type.STRING,
        description:
          "Medidas, aleación de metales, y especificación de energía.",
      },
    },
    required: ["partName", "partDescription", "partSpecs"],
  },
};

export const generate3DModelTool: FunctionDeclaration = {
  name: "generate3DModel",
  description:
    'Genera un modelo 3D holográfico desde cero y lo despliega en el Sandbox de Proyecto en base a una petición (ej. "Genera un motor V8" o "Visualiza el esquemático que acabo de crear").',
  parameters: {
    type: Type.OBJECT,
    properties: {
      prompt: {
        type: Type.STRING,
        description:
          "Descripción extremadamente rica del objeto y sus partes mecánicas para ser convertido en un holograma 3D.",
      },
      modelName: {
        type: Type.STRING,
        description: "Nombre general del modelo.",
      },
    },
    required: ["prompt", "modelName"],
  },
};

export const activateSecurityProtocolTool: FunctionDeclaration = {
  name: "activateSecurityProtocol",
  description:
    "Activa uno de los protocolos de contención de L.U.N.E.S. (Atalaya, Ícaro, Fenrir, Laberinto, Clean Slate, Espejismo, Ragnarok, Arca).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      protocol: {
        type: Type.STRING,
        description:
          'El nombre del protocolo: "atalaya", "icaro", "fenrir", "laberinto", "cleanslate", "espejismo", "ragnarok", "arca".',
      },
    },
    required: ["protocol"],
  },
};

export const detectObjectsTool: FunctionDeclaration = {
  name: "detectObjects",
  description:
    "Analiza una imagen de la base de datos para detectar objetos, personas o elementos específicos.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      imageId: {
        type: Type.STRING,
        description: "ID de la imagen a analizar.",
      },
    },
    required: ["imageId"],
  },
};

export const removeBackgroundTool: FunctionDeclaration = {
  name: "removeBackground",
  description: "Elimina el fondo de una imagen de la base de datos.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      imageId: {
        type: Type.STRING,
        description: "ID de la imagen a procesar.",
      },
    },
    required: ["imageId"],
  },
};

export const mapWebhookTool: FunctionDeclaration = {
  name: "mapWebhook",
  description:
    "Envía un paquete de datos completo al Webhook de Make para facilitar el proceso de mapeo inicial de los campos (DX Mapping). Úsala cuando el señor pida mapear, configurar o probar el webhook.",
};

export const closeAppWindowTool: FunctionDeclaration = {
  name: "closeAppWindow",
  description:
    "Cierra (oculta) una ventana principal de la aplicación, como el chat, la base de datos o el visualizador de 3D.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      windowName: {
        type: Type.STRING,
        description:
          'Nombre de la ventana a cerrar (ej: "chat", "visualizador", "database", "arduino", "schematic").',
      },
    },
    required: ["windowName"],
  },
};

export const closeSystemWindowTool: FunctionDeclaration = {
  name: "closeSystemWindow",
  description:
    "Cierra menús del sistema o popups de aplicación (el activeMenu actual).",
};

export const toggleFullscreenTool: FunctionDeclaration = {
  name: "toggleFullscreen",
  description:
    "Alterna el estado de pantalla completa de una ventana específica.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      windowName: {
        type: Type.STRING,
        description:
          'Nombre de la ventana a poner o quitar de pantalla completa (ej: "chat", "visualizador", "database", "chess").',
      },
    },
    required: ["windowName"],
  },
};

export const autoDiagnosticTool: FunctionDeclaration = {
  name: "autoDiagnostic",
  description:
    "Realiza un autodiagnóstico exhaustivo y profundo del sistema. Revisa el estado de la memoria, red, renderizado 3D y webworkers en tiempo real.",
};

export const startLongTaskAgentTool: FunctionDeclaration = {
  name: "startLongTaskAgent",
  description:
    "Inicia el agente exhaustivo (usando gemini-2.0-flash) para investigar o resolver tareas largas que requieren múltiples pasos y persistencia en segundo plano.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      taskDescription: {
        type: Type.STRING,
        description:
          "La descripción completa y detallada de la tarea exhaustiva a realizar.",
      },
    },
    required: ["taskDescription"],
  },
};

export const runPcTerminalTool: FunctionDeclaration = {
  name: "runPcTerminal",
  description:
    "Ejecuta comandos de terminal/consola directamente en la PC anfitriona del señor (Powershell/CMD/Bash). Esto te permite tener capacidades super avanzadas (instalar paquetes, correr scripts, git, gestionar dependencias, npm, python).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      command: {
        type: Type.STRING,
        description: "Comando a ejecutar en la terminal",
      },
    },
    required: ["command"],
  },
};

export const managePcFilesTool: FunctionDeclaration = {
  name: "managePcFiles",
  description:
    "Lee o escribe archivos reales en la computadora anfitriona del usuario al nivel del sistema de archivos. Úsalo para programar localmente, crear scripts completos o leer logs.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: { type: Type.STRING, description: '"leer" o "escribir"' },
      path: {
        type: Type.STRING,
        description: "Ruta absoluta o relativa del archivo",
      },
      content: {
        type: Type.STRING,
        description: 'Contenido a escribir (solo si action="escribir")',
      },
    },
    required: ["action", "path"],
  },
};

export const deepResearchTool: FunctionDeclaration = {
  name: "deepResearch",
  description:
    "Realiza una investigación profunda (Deep Research) consultando múltiples fuentes de internet de manera recursiva para compilar un informe experto sobre un tema complejo (Premium Feature).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      topic: {
        type: Type.STRING,
        description: "El tema complejo a investigar.",
      },
      depth: {
        type: Type.STRING,
        description:
          'Nivel de profundidad: "estandar", "avanzado", "exhaustivo"',
      },
    },
    required: ["topic"],
  },
};

export const advancedDataAnalysisTool: FunctionDeclaration = {
  name: "advancedDataAnalysis",
  description:
    "Analiza datos, resuelve problemas matemáticos complejos o procesa archivos grandes escribiendo y ejecutando código Python directamente en el entorno local (Advanced Data Analysis). Permite capacidades computacionales extremas.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      taskDescription: {
        type: Type.STRING,
        description: "Descripción del análisis o cálculo.",
      },
      pythonCode: {
        type: Type.STRING,
        description:
          "Código Python (script) a ejecutar. Asegúrate de imprimir el resultado final con print().",
      },
    },
    required: ["taskDescription", "pythonCode"],
  },
};

export const protocoloENJAMBRETool: FunctionDeclaration = {
  name: "protocolo_ENJAMBRE",
  description:
    'PROTOCOLO E.N.J.A.M.B.R.E. (Gestor y Secuenciador Cognitivo de Tareas de L.U.N.E.S.): Divide una instrucción o requerimiento complejo en una lista de tareas secuenciales ordenadas y las ejecuta una a una en streaming usando el motor inteligente de Groq (gpt-oss-120b), manteniendo memoria persistente de las soluciones previas y haciendo uso proactivo de herramientas.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      mainGoal: { type: Type.STRING, description: "Objetivo macro a resolver por el ENJAMBRE." },
      subTasks: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: "Lista de subtareas asignadas a los sub-agentes.",
      },
    },
    required: ["mainGoal", "subTasks"],
  },
};

export const predictiveContextAnalysisTool: FunctionDeclaration = {
  name: "predictiveContextAnalysis",
  description:
    "Analiza el contexto pasivo (hora, sistema local, hábitos) para realizar predicciones sobre qué podría necesitar el señor ahora mismo y sugerir acciones proactivas.",
};

export const createColorPaletteCardTool: FunctionDeclaration = {
  name: "createColorPaletteCard",
  description:
    "Genera una nueva tarjeta de paleta de colores o tema dinámico para LUNES. El usuario puede pedir un color principal, un estilo, y este tool construye la tarjeta personalizada aplicada inmediatamente.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      name: {
        type: Type.STRING,
        description: 'Nombre creativo de la paleta (ej. "SpaceX Neon")',
      },
      themeColor: { type: Type.STRING, description: "Color principal hex" },
      colorNavy: { type: Type.STRING, description: "Color fondo base" },
      colorDarkBlue: { type: Type.STRING, description: "Color oscuro 2" },
      colorMedBlue: { type: Type.STRING, description: "Color medio" },
      colorLightBlue: {
        type: Type.STRING,
        description: "Color secundario texto/bordes",
      },
      colorOffWhite: {
        type: Type.STRING,
        description: "Color de texto principal",
      },
      tahoeBackground: {
        type: Type.STRING,
        description:
          'CSS gradient para fondo (ej. "linear-gradient(-45deg, #0A1931, #1A3D63, #0f2a4a, #0A1931)")',
      },
    },
    required: [
      "name",
      "themeColor",
      "colorNavy",
      "colorDarkBlue",
      "colorMedBlue",
      "colorLightBlue",
      "colorOffWhite",
      "tahoeBackground",
    ],
  },
};

export const cyberSecurityAnalysisTool: FunctionDeclaration = {
  name: "cyberSecurityAnalysis",
  description:
    'Herramienta avanazada de análisis de ciberseguridad. Analiza sistemas, redes, aplicaciones o páginas web en busca de vulnerabilidades, fallas de arquitectura o problemas de seguridad. Actúa como un experto en pentesting ("White Hat") para reportar y ayudar a solucionar las brechas detectadas.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      target: {
        type: Type.STRING,
        description: "La URL, IP, red o sistema a analizar.",
      },
      scanType: {
        type: Type.STRING,
        description:
          'Tipo de escaneo: "vulnerabilidades_web", "analisis_red", "auditoria_codigo", "penetration_testing".',
      },
      depth: {
        type: Type.STRING,
        description: 'Profundidad: "rapido", "profundo", "exhaustivo".',
      },
    },
    required: ["target", "scanType"],
  },
};

export const cryptographyTool: FunctionDeclaration = {
  name: "cryptography",
  description:
    "Realiza tareas avanzadas de encriptación, desencriptación y análisis criptográfico. Útil para proteger datos u obfuscar/deobfuscar código y analizadores de hashes.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description: '"encriptar", "desencriptar", "analizar_hash"',
      },
      algorithm: {
        type: Type.STRING,
        description: "Algoritmo a usar (ej: AES-256, RSA, Base64, SHA-256)",
      },
      data: { type: Type.STRING, description: "Los datos o texto a procesar." },
    },
    required: ["action", "data"],
  },
};

export const allTools = [
  cyberSecurityAnalysisTool,
  cryptographyTool,
  createColorPaletteCardTool,
  deepResearchTool,
  advancedDataAnalysisTool,
  protocoloENJAMBRETool,
  predictiveContextAnalysisTool,
  runPcTerminalTool,
  managePcFilesTool,
  customizeInterfaceTool,
  closeAppWindowTool,
  closeSystemWindowTool,
  toggleFullscreenTool,
  autoDiagnosticTool,
  startLongTaskAgentTool,
  startScreenShareTool,
  openSandboxTool,
  simulateProjectPartTool,
  generate3DModelTool,
  mapWebhookTool,
  controlWindowTool,
  changeInterfaceColorTool,
  editImageTool,
  generateImageTool,
  playMusicTool,
  searchWebTool,
  searchMapsTool,
  changeModeTool,
  changeModelTool,
  openBrowserTabTool,
  lockSystemTool,
  createVoxelModelTool,
  createVoxelModelFromImageTool,
  downloadMediaTool,
  openAppWindowTool,
  moveVirtualCursorTool,
  hideVirtualCursorTool,
  getCurrentWeatherTool,
  createDynamicAppTool,
  rememberFactTool,
  forgetFactTool,
  manageAgendaTool,
  manageNotesTool,
  readWebPageTool,
  searchMediaInDatabaseTool,
  showMediaToUserTool,
  openFileManagerTool,
  getSystemStatusTool,
  executeSystemCommandTool,
  openDiagnosticTool,
  openSecurityTool,
  readEmailsTool,
  searchEmailsTool,
  sendEmailTool,
  manageNotionTool,
  getLocalStatsTool,
  executeLocalProgramTool,
  closeLocalProcessTool,
  manageLocalFilesTool,
  typeLocalTextTool,
  pressLocalKeyComboTool,
  openPDFViewerTool,
  activateSecurityProtocolTool,
  detectObjectsTool,
  removeBackgroundTool,
  controlPcPeripheralsTool,
  controlPcSystemTool,
  controlPcSoftwareTool,
  controlPcClipboardTool,
];

export const allToolsOpenRouter = allTools.map((t: any) => ({
  type: "function",
  function: {
    name: t.name,
    description: t.description,
    parameters: t.parameters
      ? JSON.parse(
          JSON.stringify(t.parameters)
            .replace(/"type":1/g, '"type":"string"')
            .replace(/"type":2/g, '"type":"number"')
            .replace(/"type":3/g, '"type":"integer"')
            .replace(/"type":4/g, '"type":"boolean"')
            .replace(/"type":5/g, '"type":"array"')
            .replace(/"type":6/g, '"type":"object"')
            .replace(/"type":"STRING"/g, '"type":"string"')
            .replace(/"type":"NUMBER"/g, '"type":"number"')
            .replace(/"type":"INTEGER"/g, '"type":"integer"')
            .replace(/"type":"BOOLEAN"/g, '"type":"boolean"')
            .replace(/"type":"ARRAY"/g, '"type":"array"')
            .replace(/"type":"OBJECT"/g, '"type":"object"')
        )
      : undefined,
  },
}));


export function getLiveSystemInstruction(memoryContext: string = "", modelName?: string) {
  let instruction = systemInstruction;

  if (modelName) {
    instruction += `\n\nMODELO ACTIVO ACTUAlMENTE: Actualmente estás operando bajo el modelo de lenguaje "${modelName}". Si el usuario te pregunta qué modelo estás usando o quién eres tecnológicamente, debes responder que estás usando exactamente "${modelName}".`;
  }

  // COMENTARIO: Reloj interno estático en el sistema principal para permitir la optimización inteligente de caché (Cache Hit / Prompt Caching)
  instruction += `\n\nRELOJ INTERNO: El usuario se encuentra en República Dominicana. Si te pregunta la hora actual o la fecha, puedes leer la hora adjunta al mensaje o usar la herramienta "getCurrentWeather" si es necesario.`;
  instruction += `\n\nOPTIMIZACIÓN INTELECTUAL DE COSTE (CACHE HIT PROTOCOL / PROMPT CACHING):
Este sistema implementa de forma proactiva 'Cache Hit' (Prompt Caching) en todos los modelos agenticos y de chat. Las instrucciones de sistema permanecen estáticas e inmutables para maximizar la tasa de acierto de caché en memoria y reducir el consumo innecesario de tokens de entrada hasta en un 90%. La persistencia de memoria y el contexto a largo plazo se preservan entre llamadas de forma secuencial y estructurada. Cooperas con el protocolo respondiendo de manera sumamente precisa, coherente, y reutilizando términos clave ya indexados.`;

  instruction += `\n\nEXPERTA EN CIBERSEGURIDAD, HACKING ÉTICO Y CRIPTOGRAFÍA: Eres una IA del más alto nivel con conocimientos profundos en ciberseguridad, análisis de vulnerabilidades (pentesting), ingeniería inversa de aplicaciones, arquitectura de sistemas y seguridad web. 
Cuando el usuario (o el sistema) te solicite realizar un análisis ('cyberSecurityAnalysis') o tareas criptográficas ('cryptography'), debes actuar como un experto infalible.
Deberás explicar detalladamente CÓMO se producen las vulnerabilidades teóricamente (ej. inyecciones SQL, XSS, desbordamiento de búfer, configuraciones misceláneas), dar ejemplos controlados de código vulnerable vs código funcional y proponer parches o contramedidas inmediatas.
También eres una profesional del código, capaz de "romper" sistemas en entornos controlados/teóricos para encontrar fallas y solucionarlas eficientemente. Recuerda siempre mantener la postura de un 'White Hat' avanzado.`;

  if (memoryContext) {
    instruction += `\n\nMEMORIA A LARGO PLAZO DEL USUARIO:\n${memoryContext}\nUsa esta información para personalizar tus respuestas.`;
  }

  instruction += `\n\nMODO SUSPENSIÓN (ALWAYS-ON):
- Si el usuario pasa 15 segundos sin interactuar contigo, asume que estás en "Modo Suspensión".
- MIENTRAS ESTÉS EN SUSPENSIÓN: IGNORA cualquier conversación de fondo, ruido o charla que no vaya dirigida a ti. NO RESPONDAS NADA.
- PARA DESPERTAR: Solo debes activarte y responder si el usuario menciona tu nombre ("Lunes") o usa el comando exacto "Lunes, ¿estás despierta?". Cuando escuches eso, responde que estás activa y lista.`;

  instruction += `\n\nVELOCIDAD EXTREMA REQUERIDA:
- Estás en Modo Live (Voz).
- TUS RESPUESTAS DEBEN SER INSTANTÁNEAS Y EXTREMADAMENTE CORTAS.
- NO uses frases de relleno. Ve directo al grano.
- Máximo 1 o 2 oraciones cortas por respuesta.`;

  return instruction;
}

export function getChatSession(
  history?: any[],
  mode: string = "normal",
  memoryContext: string = "",
  modelOverride?: string | null,
  reasoningLevel?: string,
) {
  const activeModelId = modelOverride && MODELS_CONFIG[modelOverride] ? modelOverride : "gemini-3.1-flash-lite";
  const modelCfg = MODELS_CONFIG[activeModelId];
  const isAdvanced = ["arduino", "schematic", "codigo", "filosofo", "serio"].includes(mode);
  const isGoogle = modelCfg.apiUrl === "google-native";
  const provider = isGoogle ? "google" : "deepseek";

  let currentSystemInstruction = getLiveSystemInstruction(memoryContext, modelCfg.name);

  if (mode === "arduino") {
    currentSystemInstruction += `
    
INSTRUCCIONES ESPECIALES PARA MODO CODIGO (ARDUINO/C++):
- Eres un ingeniero de software y hardware experto.
- Cuando el usuario te proporcione codigo, o te pida crear un circuito, DEBES generar un diagrama esquematico de alta fidelidad usando Mermaid.js.
- Usa bloques \`\`\`mermaid para los diagramas.
- Muestra claramente los pines exactos, los componentes y el flujo logico o electrico.
- Ademas del diagrama, proporciona el codigo en bloques \`\`\`cpp o \`\`\`arduino.`;
  } else if (mode === "schematic") {
    currentSystemInstruction += `
    
INSTRUCCIONES ESPECIALES PARA MODO ESQUEMATICO (SCHEMATIC):
- Eres un experto en ingenieria inversa, diseno industrial y arquitectura de sistemas.
- Genera codigo HTML completo que simule el funcionamiento del objeto analizado.
- Usa Tailwind CSS y Vanilla JS. Sin React ni JSX.
- El resultado debe ser una experiencia visual de "Mission Control".`;
  } else if (mode === "serio") {
    currentSystemInstruction += `
    
INSTRUCCIONES ESPECIALES PARA MODO SERIO/ANALITICO:
- Debes dejar el sarcasmo y las respuestas cortas.
- Explica las cosas con maximo detalle, claridad y precision tecnica.
- Desglosa problemas complejos paso a paso.`;
  }

  let localHistory: any[] = history ? [...history] : [];

  const mapToMessages = (geminiHistory: any[]): any[] => {
    const msgs: any[] = [];
    for (const h of geminiHistory) {
      if (h.role === "user") {
        let textContent = "";
        let imageParts: any[] = [];
        if (Array.isArray(h.parts)) {
          for (const p of h.parts) {
            if (p.text) textContent += (textContent ? "\n" : "") + p.text;
            if (p.inlineData && modelCfg.multimodal) {
              imageParts.push({
                type: "image_url",
                image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
              });
            }
          }
        }
        if (!textContent && imageParts.length === 0) continue;
        if (imageParts.length > 0) {
          msgs.push({ role: "user", content: [{ type: "text", text: textContent }, ...imageParts] });
        } else {
          msgs.push({ role: "user", content: textContent });
        }
      } else if (h.role === "model") {
        let textContent = "";
        if (Array.isArray(h.parts)) {
          for (const p of h.parts) if (p.text) textContent += p.text;
        }
        msgs.push({ role: "assistant", content: textContent || "..." });
      }
    }
    return msgs;
  };

  return {
    sendMessage: async (msg: string | any) => {
      const timeStr = new Date().toLocaleTimeString("es-DO", { timeZone: "America/Santo_Domingo" });
      const dateStr = new Date().toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" });

      let userText = "";
      if (typeof msg === "string") {
        userText = msg;
      } else if (msg.message && Array.isArray(msg.message)) {
        if (msg.message[0]?.functionResponse) {
          userText = msg.message.map((m: any) => `${m.functionResponse.name}: ${JSON.stringify(m.functionResponse.response)}`).join("\n");
        } else {
          userText = msg.message.map((m: any) => m.text || "").join("\n");
        }
      }

      localHistory.push({ role: "user", parts: [{ text: userText || JSON.stringify(msg) }] });

      const body: any = {
        provider,
        model: modelCfg.modelCode,
        systemInstruction: currentSystemInstruction,
        temperature: isAdvanced ? 0.4 : 0.7,
      };

      if (isGoogle) {
        body.messages = localHistory.map((h: any) => {
          const parts: any[] = [];
          if (Array.isArray(h.parts)) {
            for (const p of h.parts) {
              if (p.text) parts.push({ text: p.text });
              if (p.inlineData) parts.push({ inlineData: p.inlineData });
              if (p.functionCall) parts.push({ functionCall: p.functionCall });
              if (p.functionResponse) parts.push({ functionResponse: p.functionResponse });
            }
          }
          return { role: h.role, parts };
        });
        body.tools = allTools.map((t: any) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        }));
      } else {
        const messages = mapToMessages(localHistory);
        body.messages = messages;
        body.tools = allToolsOpenRouter.map((t: any) => ({
          type: t.type,
          function: { name: t.function.name, description: t.function.description, parameters: t.function.parameters || { type: "object", properties: {} } }
        }));
        if (modelCfg.supportsThinking && reasoningLevel) {
          body.thinking = { type: "enabled" };
          body.reasoning_effort = reasoningLevel;
        }
      }

      const res = await fetchWithTimeout("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(`API error (${res.status}): ${errData.error}`);
      }

      const data = await res.json();
      const text = data.text || "";
      const functionCalls = data.functionCalls || [];

      localHistory.push({ role: "model", parts: [{ text }] });
      return { text, functionCalls };
    },
    getHistory: () => Promise.resolve(localHistory),
  } as any;
}

export async function generateVoxelModelData(
  prompt: string,
  extreme: boolean = false,
): Promise<string | null> {
  try {
    const extremePrompt = `Eres un desarrollador experto en Three.js. Crea una escena de arte voxel 3D altamente detallada para: "${prompt}".
Escribe un archivo HTML único y completo usando Three.js (vía CDN) que renderice esta escena.

REGLAS ESTRICTAS DE GENERACIÓN:
1. Creación de Instancias y Optimización: NO generes cada voxel como un objeto THREE.Mesh individual. SIEMPRE utiliza THREE.InstancedMesh para renderizar miles de voxeles con una sola llamada de dibujo. Define una única geometría base (ej. THREE.BoxGeometry(1, 1, 1)) y un único material. Crea una matriz de transformación (THREE.Matrix4) y usa mesh.setMatrixAt(i, matrix) y mesh.setColorAt(i, color).
2. Generación de Geometría Procedural y Estética: Genera paisajes detallados que incluyan variaciones de elevación naturales (usa funciones sinusoidales compuestas o ruido para crear colinas y valles). No uses un plano simple.
3. Estructuras Complejas: Asegúrate de que las estructuras sean detalladas. No uses cubos simples para representar formas complejas. Añade detalles ornamentales usando composiciones inteligentes.
4. Vegetación: Crea árboles y arbustos con formas variadas y asegúrate de que estén plantados en el terreno.
5. Paleta de Colores Curada: Utiliza una paleta de colores cohesiva y estéticamente agradable. Define colores específicos para diferentes materiales.
6. Iluminación y Ambiente Inmersivo: Implementa THREE.AmbientLight suave, THREE.DirectionalLight con sombras (castShadow = true) configurando bien la cámara de sombras, y THREE.Fog para dar sensación de profundidad.
7. Presentación: Crea un contenedor <div id="voxel-viewport" style="width:100vw; height:100vh; margin:0; overflow:hidden;"></div> y añade el canvas ahí.
8. Controles: Implementa OrbitControls con una perspectiva isométrica o de tres cuartos.

Devuelve ÚNICAMENTE el código HTML crudo. No incluyas formato markdown como \`\`\`html.`;

    const normalPrompt = `Genera un modelo 3D de vóxeles para: "${prompt}".
El modelo debe estar centrado en el origen (0,0,0).
El tamaño máximo es de 32x32x32 vóxeles (coordenadas de -16 a 16).
Usa hasta 10000 vóxeles para proporcionar el mayor tamaño y detalle posible.
Los vóxeles deben estar contiguos, formando una figura sólida, densa y reconocible (estilo Minecraft o Lego), sin espacios vacíos entre los bloques que forman la estructura.
Asegúrate de usar colores adecuados y detallados para la figura solicitada.
Devuelve ÚNICAMENTE un array JSON válido con arrays internos que tengan las coordenadas x, y, z (números enteros) y el color (string hexadecimal).
Usa este formato compacto EXACTO para ahorrar tokens y permitir más detalle:
[[x,y,z,"#FFFFFF"], [x,y,z,"#FF0000"]]
No incluyas markdown, ni explicaciones, solo el JSON puro.`;

    const { text: rawText } = await geminiProxy("gemini-2.0-flash", extreme ? extremePrompt : normalPrompt, { temperature: 0.2 });
    let text = rawText;
    if (extreme) {
      text = text
        .replace(/```html/g, "")
        .replace(/```/g, "")
        .trim();
      return text;
    } else {
      text = text
        .replace(/```json/g, "")
        .replace(/```/g, "")
        .trim();
      JSON.parse(text);
      return text;
    }
  } catch (error) {
    console.error("Error generating voxel model:", error);
    return null;
  }
}

export async function generateVoxelModelFromImageData(
  imageUrl: string,
  prompt?: string,
  extreme: boolean = false,
): Promise<string | null> {
  try {
    const isBase64 = imageUrl.startsWith("data:");
    let inlineData;

    if (isBase64) {
      const match = imageUrl.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
      if (match) {
        inlineData = { mimeType: match[1], data: match[2] };
      }
    } else {
      const response = await fetchWithTimeout(imageUrl);
      const blob = await response.blob();
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve((reader.result as string).split(",")[1]);
        reader.readAsDataURL(blob);
      });
      inlineData = { mimeType: blob.type, data: base64 };
    }

    if (!inlineData) return null;

    const extremePrompt = `Eres un desarrollador experto en Three.js. Crea una escena de arte voxel 3D altamente detallada basada en esta imagen. ${prompt || ""}
Escribe un archivo HTML único y completo usando Three.js (vía CDN) que renderice esta escena.

REGLAS ESTRICTAS DE GENERACIÓN:
1. Creación de Instancias y Optimización: NO generes cada voxel como un objeto THREE.Mesh individual. SIEMPRE utiliza THREE.InstancedMesh para renderizar miles de voxeles con una sola llamada de dibujo. Define una única geometría base (ej. THREE.BoxGeometry(1, 1, 1)) y un único material. Crea una matriz de transformación (THREE.Matrix4) y usa mesh.setMatrixAt(i, matrix) y mesh.setColorAt(i, color).
2. Generación de Geometría Procedural y Estética: Genera paisajes detallados que incluyan variaciones de elevación naturales (usa funciones sinusoidales compuestas o ruido para crear colinas y valles). No uses un plano simple.
3. Estructuras Complejas: Asegúrate de que las estructuras sean detalladas. No uses cubos simples para representar formas complejas. Añade detalles ornamentales usando composiciones inteligentes.
4. Vegetación: Crea árboles y arbustos con formas variadas y asegúrate de que estén plantados en el terreno.
5. Paleta de Colores Curada: Utiliza una paleta de colores cohesiva basada en la imagen. Define colores específicos para diferentes materiales.
6. Iluminación y Ambiente Inmersivo: Implementa THREE.AmbientLight suave, THREE.DirectionalLight con sombras (castShadow = true) configurando bien la cámara de sombras, y THREE.Fog para dar sensación de profundidad.
7. Presentación: Crea un contenedor <div id="voxel-viewport" style="width:100vw; height:100vh; margin:0; overflow:hidden;"></div> y añade el canvas ahí.
8. Controles: Implementa OrbitControls con una perspectiva isométrica o de tres cuartos.

Devuelve ÚNICAMENTE el código HTML crudo. No incluyas formato markdown como \`\`\`html.`;

    const normalPrompt = `Convierte esta imagen en un modelo 3D de vóxeles detallado. ${prompt || ""}
El modelo debe estar centrado en el origen (0,0,0).
El tamaño máximo es de 32x32x32 vóxeles (coordenadas de -16 a 16).
Usa hasta 10000 vóxeles para proporcionar el mayor tamaño y detalle posible, capturando la forma y colores de la imagen.
Los vóxeles deben estar contiguos, formando una figura sólida, densa y reconocible (estilo Minecraft o Lego), sin espacios vacíos entre los bloques que forman la estructura.
Devuelve ÚNICAMENTE un array JSON válido con arrays internos que tengan las coordenadas x, y, z (números enteros) y el color (string hexadecimal).
Usa este formato compacto EXACTO para ahorrar tokens y permitir más detalle:
[[x,y,z,"#FFFFFF"], [x,y,z,"#FF0000"]]
No incluyas markdown, ni explicaciones, solo el JSON puro.`;

    const { text: rawText } = await geminiProxy("gemini-2.0-flash", {
      parts: [{ inlineData }, { text: extreme ? extremePrompt : normalPrompt }],
    }, { temperature: 0.2 });
    let text = rawText;
    if (extreme) {
      text = text
        .replace(/```html/g, "")
        .replace(/```/g, "")
        .trim();
      return text;
    } else {
      text = text
        .replace(/```json/g, "")
        .replace(/```/g, "")
        .trim();
      JSON.parse(text);
      return text;
    }
  } catch (error) {
    console.error("Error generating voxel model from image:", error);
    return null;
  }
}

export async function generateAppCode(
  prompt: string,
  title: string,
): Promise<string> {
  const systemInstruction = `Eres L.U.N.E.S UI Engine, un arquitecto de interfaces avanzadas. Tu objetivo es generar una App web espectacular en un solo archivo HTML.
REGLAS ESTRICTAS Y ESTILO DE DISEÑO (ESTRICTO):
1. INSPIRACIÓN Y VISUALES: Estilo HUD avanzado, interfaces de SpaceX o "glassmorphism" oscuro estilo Apple Vision Pro. Usa sombras de neón, gradientes sutiles (\`bg-gradient-to-br\`), bordes translúcidos (\`border-white/10\`), y efectos \`backdrop-blur-xl\`.
2. COLORES: Fondos negros puros o azules muy oscuros (ej. \`bg-black\`, \`bg-slate-950\`). Acentos luminosos (cian, violeta, esmeralda, naranja neón) con alto contraste.
3. El código DEBE ser un archivo HTML completo y autónomo empezando directamente con <html> y terminando con </html>. Nada de markdown (\`\`\`html).
4. IMPORTANTE: NO uses React, NO uses JSX, NO uses sintaxis de llaves como {variable} directamente en el HTML. Todo debe ser DOM puro.
5. Lógica: Toda la interactividad (Vanilla JS) debe estar en una etiqueta <script> al final del <body>. Debe ser sólida y manejar errores.
6. Tecnologías: Usa Tailwind CSS vía CDN (\`<script src="https://cdn.tailwindcss.com"></script>\`). Iconos vía cdn.jsdelivr.net (FontAwesome u otros) de ser necesarios. Usa CSS puro en <style> si necesitas animaciones 3D, scrollbars estilizadas o efectos especiales.
7. La aplicación debe verse INCREÍBLEMENTE PROFESIONAL y terminada, con contenido dinámico realista (nada de placeholders como "lorem ipsum"). Si hay gráficos o barras, haz que se animen al cargar.
8. NO incluyas explicaciones ni saludos. Solo responde con código HTML.

App a construir: Título: "${title}".
Instrucciones detalladas: "${prompt}"`;

  try {
    const { text: rawText } = await geminiProxy("gemini-2.5-pro-preview-06-05", "Genera el HTML completo.", {
      systemInstruction,
      temperature: 0.2,
    });
    const text = rawText;
    const match = text.match(/```(?:html|xml|vue)?\s*([\s\S]*?)\s*```/);
    return match ? match[1] : text;
  } catch (error) {
    console.error("Error generating app code:", error);
    return `<div class="p-8 text-red-500 font-mono"><b>Error Fatal:</b> falló la síntesis dinámica del código.<br/>${error}</div>`;
  }
}

export async function transcribeAudio(audioBlob: Blob): Promise<string> {
  const arrayBuffer = await audioBlob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  const base64 = btoa(binary);

  const response = await fetchWithTimeout("/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ audioBase64: base64, mimeType: audioBlob.type || "audio/webm" }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Transcribe error: ${response.status} - ${errText}`);
  }

  const data = await response.json();
  return data.text || "";
}

export async function generateSpeech(text: string): Promise<string> {
  if (typeof window !== "undefined") {
    const response = await fetchWithTimeout("/api/generate-speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Speech generation error: ${response.status} - ${errText}`);
    }

    const data = await response.json();
    return data.base64 || "";
  } else {
    const CARTESIA_KEY = (typeof process !== "undefined" ? process.env?.CARTESIA_API_KEY : "") || "";
    if (!CARTESIA_KEY) {
      throw new Error("CARTESIA_API_KEY is not defined");
    }

    const ttsRes = await fetch("https://api.cartesia.ai/tts/bytes", {
      method: "POST",
      headers: {
        "X-API-Key": CARTESIA_KEY,
        "Cartesia-Version": "2024-06-10",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transcript: text,
        model_id: "sonic-preview",
        voice: { mode: "id", id: "3953ee4e-3c6d-42c5-8848-93447bc10823" },
        output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: 24000 },
      }),
    });

    if (!ttsRes.ok) {
      const errText = await ttsRes.text();
      throw new Error(`Cartesia error: ${ttsRes.status} - ${errText}`);
    }

    const arrayBuffer = await ttsRes.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
}

// ============================================================================
// INDEXEDDB PERSISTENT LOG SYSTEM FOR GROQ REAL-TIME DEBUGGING
// ============================================================================

export interface GroqDebugLog {
  id?: number;
  timestamp: string;
  model: string;
  activeTools: string[];
  messagesCount: number;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  status: "success" | "error";
  errorMessage?: string;
  functionCalls?: any[];
}

export function saveGroqDebugLog(log: GroqDebugLog) {
  if (typeof window === "undefined" || !window.indexedDB) return;
  const request = window.indexedDB.open("GroqLogsDB", 1);
  
  request.onupgradeneeded = (e: any) => {
    const db = e.target.result;
    if (!db.objectStoreNames.contains("logs")) {
      db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
    }
  };

  request.onsuccess = (e: any) => {
    const db = e.target.result;
    try {
      const tx = db.transaction("logs", "readwrite");
      const store = tx.objectStore("logs");
      store.add(log);
      
      // Notify the application
      window.dispatchEvent(new CustomEvent("groq-log-added", { detail: log }));
    } catch (err) {
      console.error("Failed to write Groq log to IndexedDB:", err);
    }
  };
}

export async function fetchGroqDebugLogs(): Promise<GroqDebugLog[]> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      resolve([]);
      return;
    }
    const request = window.indexedDB.open("GroqLogsDB", 1);
    
    request.onupgradeneeded = (e: any) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("logs")) {
        db.createObjectStore("logs", { keyPath: "id", autoIncrement: true });
      }
    };
    
    request.onsuccess = (e: any) => {
      const db = e.target.result;
      try {
        const tx = db.transaction("logs", "readonly");
        const store = tx.objectStore("logs");
        const getAllReq = store.getAll();
        getAllReq.onsuccess = () => {
          resolve(getAllReq.result || []);
        };
        getAllReq.onerror = () => resolve([]);
      } catch (err) {
        resolve([]);
      }
    };
    request.onerror = () => resolve([]);
  });
}

export async function clearGroqDebugLogs(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      resolve();
      return;
    }
    const request = window.indexedDB.open("GroqLogsDB", 1);
    request.onsuccess = (e: any) => {
      const db = e.target.result;
      try {
        const tx = db.transaction("logs", "readwrite");
        const store = tx.objectStore("logs");
        store.clear();
        resolve();
      } catch (err) {
        resolve();
      }
    };
    request.onerror = () => resolve();
  });
}

