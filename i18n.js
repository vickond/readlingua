const LANGUAGES = {en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', ru: 'Русский'};
const TRANSLATION_LANGUAGES = {...LANGUAGES, 'pt-PT': 'Português', 'zh-CN': '简体中文', 'ja-JP': '日本語'};
const OCR_LANG = {en: 'eng', de: 'deu', fr: 'fra', es: 'spa', ru: 'rus', 'pt-PT': 'por', 'zh-CN': 'chi_sim', 'ja-JP': 'jpn'};
const EN_RU = Object.freeze({source: 'en', target: 'ru'});

function isEnglishRussian(pair) {
  return pair.source === 'en' && pair.target === 'ru';
}

function cardPair(card) {
  return card?.sourceLang ? {source: card.sourceLang, target: card.targetLang} : EN_RU;
}

function pairKey(text, pair) {
  const key = norm(text);
  return isEnglishRussian(pair) ? key : pair.source + '>' + pair.target + ':' + key;
}

function languagePair() {
  return {source: state.settings.sourceLanguage || 'en', target: state.settings.targetLanguage || 'ru'};
}

function setLanguagePair(pair) {
  state.settings.sourceLanguage = $('sourceLanguage').value = pair.source;
  state.settings.targetLanguage = $('targetLanguage').value = pair.target;
}

function initLanguages() {
  const interfaceSelect = $('uiLanguage');
  for (const select of [interfaceSelect, $('sourceLanguage'), $('targetLanguage')]) {
    select.replaceChildren(...Object.entries(select === interfaceSelect ? LANGUAGES : TRANSLATION_LANGUAGES).map(([code, name]) => new Option(name, code)));
  }
  setLanguagePair(languagePair());
  interfaceSelect.value = Object.hasOwn(LANGUAGES, state.settings.uiLanguage) ? state.settings.uiLanguage : 'en';
  applyInterfaceLanguage(interfaceSelect.value);

  interfaceSelect.onchange = () => {
    state.settings.uiLanguage = interfaceSelect.value;
    applyInterfaceLanguage(interfaceSelect.value);
    count();
    if (activeDoc) updateDocumentBadge();
    dictStatus();
    showQuota();
    save();
  };
  const changePair = (source, target) => {
    stopReading();
    closeLookup();
    const sourceChanged = source !== languagePair().source;
    const pair = {source, target};
    setLanguagePair(pair);
    if (activeDoc) Object.assign(activeDoc, pair, {updated: Date.now()});
    if (activeDoc && sourceChanged) renderReader();
    else markSaved();
    save();
  };
  $('sourceLanguage').onchange = event => {
    const {source, target} = languagePair();
    changePair(event.target.value, event.target.value === target ? source : target);
  };
  $('targetLanguage').onchange = event => {
    const {source, target} = languagePair();
    changePair(event.target.value === source ? target : source, event.target.value);
  };
  $('swapLanguages').onclick = () => {
    const {source, target} = languagePair();
    changePair(target, source);
  };
}

let workerLanguage;
async function getOCRWorker(language, options) {
  if (worker && workerLanguage !== language) {
    await worker.terminate();
    worker = null;
  }
  if (!worker) {
    worker = await Tesseract.createWorker(language, 1, options);
    workerLanguage = language;
  }
  return worker;
}

function saveOtherLookup(force) {
  if (!force && !state.settings.autoSave && !getCard(lookup.key)) return;
  const {key, en, ru, form, context, source, pair} = lookup;
  const now = Date.now();
  const card = getCard(key) || {
    en, ru: '', context: '', note: '', created: now, due: now,
    interval: 0, reps: 0, lapses: 0, hits: 0,
    sourceLang: pair.source, targetLang: pair.target,
  };
  card.ru = ru;
  card.source = source;
  card.updated = now;
  addExample(card, context, form);
  Object.defineProperty(state.cards, key, {value: card, writable: true, enumerable: true, configurable: true});
  if (state.tomb) delete state.tomb[key];
  save();
  markSaved();
}

async function showOtherLookup(text, context, pair) {
  const id = ++request;
  const key = pairKey(text, pair);
  const reverse = allCards().map(([, card]) => card).find(card => {
    const languages = cardPair(card);
    return languages.source === pair.target && languages.target === pair.source && norm(card.ru) === norm(text);
  });
  const translated = getCard(key)?.ru || reverse?.en || '';
  lookup = {
    id, key, pair, en: text, form: text, context, source: activeDoc?.title,
    ru: translated, senses: [], status: translated ? t('Из личного словаря') : t('Для нового слова нужен онлайн-перевод или ручной ввод.'),
  };
  $('lookupExtra').hidden = true;
  $('lookupPhrase').hidden = true;
  $('contextTranslation').textContent = '';
  saveOtherLookup(false);
  paintLookup();
  paintVariants();
  if (state.settings.online && context && state.settings.autoCtx !== false) $('translateContext').click();
  if (!translated && state.settings.online) await fetchLookup(id);
}

// The Russian strings are the source labels used by the original interface.
const UI_COLUMNS = ['en', 'de', 'fr', 'es'];
const UI_MESSAGES = new Map();
function t(message, language = document.documentElement.lang) {
  const index = UI_COLUMNS.indexOf(language);
  return (index < 0 ? null : UI_MESSAGES.get(message)?.[index]) || message;
}

const originalInterfaceText = new Map();
const originalInterfaceAttributes = new Map();
function applyInterfaceLanguage(language) {
  document.documentElement.lang = language;
  document.title = t('ReadLingua — читай и запоминай', language);
  if (!originalInterfaceText.size) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest('script, style, #reader, #dictList, #libraryList')) continue;
      const label = node.textContent.trim();
      if (UI_MESSAGES.has(label)) originalInterfaceText.set(node, label);
    }
    for (const element of document.querySelectorAll('[placeholder], [aria-label], img[alt]')) {
      const labels = ['placeholder', 'aria-label', 'alt'].map(name => [name, element.getAttribute(name)])
        .filter(([, value]) => UI_MESSAGES.has(value));
      if (labels.length) originalInterfaceAttributes.set(element, labels);
    }
  }
  for (const [node, label] of originalInterfaceText) {
    node.textContent = node.textContent.replace(node.textContent.trim(), t(label, language));
  }
  for (const [element, labels] of originalInterfaceAttributes) {
    for (const [name, label] of labels) element.setAttribute(name, t(label, language));
  }
}

for (const row of `
Обрезать края скриншота|Trim screenshot edges (12.5% top and bottom, 8% sides)|Bildschirmränder zuschneiden (12,5 % oben und unten, 8 % seitlich)|Rogner les bords (12,5 % en haut et en bas, 8 % sur les côtés)|Recortar bordes (12,5 % arriba y abajo, 8 % a los lados)
ReadLingua — читай и запоминай|ReadLingua — Read and remember|ReadLingua — Lesen und merken|ReadLingua — Lire et retenir|ReadLingua — Lee y recuerda
Режим скана|Scan mode|Scanmodus|Mode de numérisation|Modo de escaneo
Авто (страница)|Auto (full page)|Auto (ganze Seite)|Auto (page entière)|Auto (página completa)
Одна колонка текста|Single text column|Eine Textspalte|Une colonne de texte|Una columna de texto
Очистить OCR|Clean up OCR text|OCR-Text bereinigen|Nettoyer le texte OCR|Limpiar texto OCR
Вернуть исходный OCR|Undo OCR cleanup|OCR-Bereinigung rückgängig machen|Annuler le nettoyage OCR|Deshacer la limpieza OCR
Перед сканированием обрежь поля, рамки и элементы интерфейса. Очистку можно отменить до сохранения текста.|Crop margins, borders and interface elements before scanning. You can undo cleanup before saving the text.|Schneide Ränder, Rahmen und Bedienelemente vor dem Scan ab. Die Bereinigung kann vor dem Speichern rückgängig gemacht werden.|Recadre les marges, les bordures et les éléments d’interface avant de numériser. Le nettoyage peut être annulé avant l’enregistrement.|Recorta los márgenes, los bordes y los elementos de interfaz antes de escanear. Puedes deshacer la limpieza antes de guardar el texto.
Читай. Понимай. Запоминай.|Read. Understand. Remember.|Lesen. Verstehen. Merken.|Lire. Comprendre. Retenir.|Lee. Comprende. Recuerda.
Переключить тему|Toggle theme|Design wechseln|Changer de thème|Cambiar tema
Язык интерфейса|Interface language|Menüsprache|Langue de l’interface|Idioma de la interfaz
Язык текста|Text language|Textsprache|Langue du texte|Idioma del texto
Встроенный офлайн-словарь: английский → русский. Для новых переводов в других направлениях включи MyMemory.|Built-in offline dictionary: English → Russian. Enable MyMemory for new translations in other directions.|Offline-Wörterbuch: Englisch → Russisch. Aktiviere MyMemory für neue Übersetzungen in andere Richtungen.|Dictionnaire hors ligne : anglais → russe. Active MyMemory pour de nouvelles traductions dans les autres sens.|Diccionario sin conexión: inglés → ruso. Activa MyMemory para traducciones nuevas en otros sentidos.
Поменять направление перевода|Swap translation direction|Übersetzungsrichtung umkehren|Inverser le sens de traduction|Invertir el sentido de traducción
Перевод на|Translate to|Übersetzen nach|Traduire en|Traducir a
Установка на iPhone/iPad:|Install on iPhone or iPad:|Auf iPhone oder iPad installieren:|Installer sur iPhone ou iPad :|Instalar en iPhone o iPad:
«Поделиться» → «На экран Домой». Сначала скачай резервную копию (Настройки): установленное приложение хранит данные отдельно от Safari.|Share → Add to Home Screen. Download a backup in Settings first; the installed app stores data separately from Safari.|Teilen → Zum Home-Bildschirm. Sichere deine Daten vorher in den Einstellungen; die App speichert sie getrennt von Safari.|Partager → Sur l’écran d’accueil. Télécharge d’abord une sauvegarde dans les paramètres ; l’app stocke ses données séparément de Safari.|Compartir → Añadir a pantalla de inicio. Descarga antes una copia en Ajustes; la app guarda sus datos por separado de Safari.
Понятно|Got it|Verstanden|Compris|Entendido
Новый текст|New text|Neuer Text|Nouveau texte|Nuevo texto
Загрузи скриншоты, фотографии страницы или вставь текст.|Upload screenshots or page photos, or paste text.|Lade Screenshots oder Seitenfotos hoch oder füge Text ein.|Ajoute des captures ou des photos de pages, ou colle du texte.|Sube capturas o fotos de páginas, o pega texto.
▧ Скриншоты / фото|▧ Screenshots / photos|▧ Screenshots / Fotos|▧ Captures / photos|▧ Capturas / fotos
TXT-файл|TXT file|TXT-Datei|Fichier TXT|Archivo TXT
Пример IELTS|IELTS sample|IELTS-Beispiel|Exemple IELTS|Ejemplo IELTS
Загруженный скриншот|Uploaded screenshot|Hochgeladener Screenshot|Capture importée|Captura cargada
Название текста (необязательно)|Text title (optional)|Texttitel (optional)|Titre du texte (facultatif)|Título del texto (opcional)
Вставь текст сюда. После распознавания можно исправить ошибки.|Paste text here. You can correct errors after recognition.|Füge hier Text ein. Nach der Erkennung kannst du Fehler korrigieren.|Colle ton texte ici. Tu peux corriger les erreurs après la reconnaissance.|Pega el texto aquí. Puedes corregir errores después del reconocimiento.
Начать читать →|Start reading →|Lesen beginnen →|Commencer à lire →|Empezar a leer →
＋ Текст|＋ Text|＋ Text|＋ Texte|＋ Texto
Нажми на слово. Для фразы — выдели её удержанием или перетаскиванием. Переводы автоматически сохраняются.|Tap a word or select a phrase to translate it.|Tippe auf ein Wort oder markiere einen Ausdruck, um ihn zu übersetzen.|Touche un mot ou sélectionne une expression pour la traduire.|Toca una palabra o selecciona una expresión para traducirla.
Резервный голос|Backup voice|Ersatzstimme|Voix de secours|Voz alternativa
Загрузка резервного голоса…|Loading backup voice…|Ersatzstimme wird geladen…|Chargement de la voix de secours…|Cargando voz alternativa…
Нажми ▶ в аудиоплеере|Press ▶ in the audio player|Drücke ▶ im Audioplayer|Appuie sur ▶ dans le lecteur audio|Pulsa ▶ en el reproductor
Читает резервный голос|Reading with backup voice|Die Ersatzstimme liest vor|Lecture avec la voix de secours|Leyendo con la voz alternativa
Читает голос устройства|Reading with device voice|Die Gerätestimme liest vor|Lecture avec la voix de l’appareil|Leyendo con la voz del dispositivo
Чтение завершено|Reading complete|Vorlesen abgeschlossen|Lecture terminée|Lectura terminada
Озвучивание не запустилось. Проверь звук устройства и подключение к интернету.|Could not play audio. Check your device sound and internet connection.|Audio konnte nicht abgespielt werden. Prüfe Ton und Internetverbindung.|Lecture audio impossible. Vérifie le son de l’appareil et la connexion Internet.|No se pudo reproducir el audio. Comprueba el sonido del dispositivo y la conexión a internet.
🔊 Читать|🔊 Read aloud|🔊 Vorlesen|🔊 Lire à voix haute|🔊 Leer en voz alta
■ Стоп|■ Stop|■ Stopp|■ Arrêter|■ Detener
✎ Текст|✎ Edit text|✎ Text bearbeiten|✎ Modifier le texte|✎ Editar texto
Перевести выделенное|Translate selection|Auswahl übersetzen|Traduire la sélection|Traducir selección
Текст для чтения|Reading text|Lesetext|Texte à lire|Texto de lectura
Мой словарь|My vocabulary|Mein Wortschatz|Mon vocabulaire|Mi vocabulario
сохранено|saved|gespeichert|enregistrées|guardadas
повторить|due|zu wiederholen|à réviser|por repasar
выучено|learned|gelernt|apprises|aprendidas
Поиск слова или перевода|Search words or translations|Wörter oder Übersetzungen suchen|Rechercher un mot ou une traduction|Buscar palabras o traducciones
Все темы|All topics|Alle Themen|Tous les thèmes|Todos los temas
Все|All|Alle|Tout|Todo
На повторение|Due for review|Zur Wiederholung|À réviser|Por repasar
Выученные|Learned|Gelernt|Apprises|Aprendidas
Без перевода|No translation|Ohne Übersetzung|Sans traduction|Sin traducción
＋ Слово|＋ Add word|＋ Wort hinzufügen|＋ Ajouter un mot|＋ Añadir palabra
Экспорт Quizlet|Export to Quizlet|Nach Quizlet exportieren|Exporter vers Quizlet|Exportar a Quizlet
Импорт Quizlet|Import from Quizlet|Aus Quizlet importieren|Importer depuis Quizlet|Importar de Quizlet
OET: медицина, письмо и разговор|OET: medicine, writing and speaking|OET: Medizin, Schreiben und Sprechen|OET : médecine, écrit et oral|OET: medicina, escritura y conversación
IELTS: академические фразы|IELTS: academic phrases|IELTS: akademische Wendungen|IELTS : expressions académiques|IELTS: expresiones académicas
Добавить пакет|Add word pack|Wortpaket hinzufügen|Ajouter une liste|Añadir un paquete
Тренировка|Practice|Üben|Entraînement|Práctica
Слова, которые вспоминались с трудом, появляются чаще.|Harder words appear more often.|Schwierige Wörter erscheinen häufiger.|Les mots difficiles reviennent plus souvent.|Las palabras difíciles aparecen más a menudo.
Карточки: текст → перевод|Flashcards: text → translation|Lernkarten: Text → Übersetzung|Cartes : texte → traduction|Tarjetas: texto → traducción
Карточки: перевод → текст|Flashcards: translation → text|Lernkarten: Übersetzung → Text|Cartes : traduction → texte|Tarjetas: traducción → texto
Аудирование|Listening|Hörverstehen|Compréhension orale|Comprensión auditiva
Правописание|Spelling|Rechtschreibung|Orthographe|Ortografía
Выбор перевода|Multiple choice|Übersetzung auswählen|Choix multiple|Opción múltiple
Предложение с пропуском|Fill in the blank|Lückensatz|Phrase à compléter|Completar la frase
На сегодня|Due today|Heute fällig|À réviser aujourd’hui|Para hoy
Все слова|All words|Alle Wörter|Tous les mots|Todas las palabras
Начать|Start|Starten|Commencer|Empezar
Сначала сохрани несколько слов из текста.|Save some words from a text first.|Speichere zuerst einige Wörter aus einem Text.|Enregistre d’abord quelques mots d’un texte.|Guarda primero algunas palabras de un texto.
Библиотека текстов|Text library|Textbibliothek|Bibliothèque de textes|Biblioteca de textos
Тексты и место остановки сохраняются на этом устройстве.|Texts and reading positions are stored on this device.|Texte und Lesepositionen werden auf diesem Gerät gespeichert.|Les textes et la position de lecture sont enregistrés sur cet appareil.|Los textos y la posición de lectura se guardan en este dispositivo.
Настройки|Settings|Einstellungen|Paramètres|Ajustes
Разрешить онлайн-перевод MyMemory|Enable MyMemory online translation|MyMemory-Onlineübersetzung aktivieren|Activer la traduction en ligne MyMemory|Activar la traducción en línea de MyMemory
Только выбранные слова и фразы отправляются внешнему сервису. Не переводите конфиденциальные данные. Бесплатный лимит — 5 000 символов в сутки, максимум 500 байт за запрос. Картинки распознаются локально в браузере; при первом запуске OCR загружается с CDN.|Selected text is sent to MyMemory. Avoid confidential data. The free limit is 5,000 characters per day and 500 bytes per request. Images are processed locally after the OCR model downloads.|Ausgewählter Text wird an MyMemory gesendet. Keine vertraulichen Daten eingeben. Kostenlos: 5.000 Zeichen pro Tag und 500 Byte pro Anfrage. Bilder werden nach dem Download des OCR-Modells lokal verarbeitet.|Le texte sélectionné est envoyé à MyMemory. Évite les données confidentielles. Limite gratuite : 5 000 caractères par jour et 500 octets par requête. Les images sont traitées localement après le téléchargement du modèle OCR.|El texto seleccionado se envía a MyMemory. Evita datos confidenciales. Límite gratuito: 5 000 caracteres al día y 500 bytes por solicitud. Las imágenes se procesan localmente tras descargar el modelo OCR.
Автоматически сохранять слова и выражения|Automatically save words and phrases|Wörter und Ausdrücke automatisch speichern|Enregistrer automatiquement les mots et expressions|Guardar automáticamente palabras y expresiones
Подсвечивать сохранённые слова|Highlight saved words|Gespeicherte Wörter markieren|Surligner les mots enregistrés|Resaltar palabras guardadas
Произношение|English accent|Englischer Akzent|Accent anglais|Acento inglés
Скорость озвучивания|Reading speed|Vorlesetempo|Vitesse de lecture|Velocidad de lectura
Голос выбирается из доступных на устройстве. Синхронизации между устройствами нет.|Voices depend on this device. Devices do not sync automatically.|Die Stimmen hängen vom Gerät ab. Eine automatische Synchronisierung gibt es nicht.|Les voix dépendent de l’appareil. La synchronisation entre appareils est manuelle.|Las voces dependen del dispositivo. La sincronización entre dispositivos es manual.
Резервная копия|Backup|Sicherung|Sauvegarde|Copia de seguridad
Сохрани словарь, библиотеку, настройки и историю повторений.|Back up your vocabulary, texts, settings and review history.|Sichere Wortschatz, Texte, Einstellungen und Lernverlauf.|Sauvegarde ton vocabulaire, tes textes, tes paramètres et ton historique.|Guarda tu vocabulario, textos, ajustes e historial de repaso.
Скачать JSON|Download JSON|JSON herunterladen|Télécharger le JSON|Descargar JSON
Восстановить JSON|Restore from JSON|Aus JSON wiederherstellen|Restaurer depuis un JSON|Restaurar desde JSON
Объединить с JSON|Merge with JSON|Mit JSON zusammenführen|Fusionner avec un JSON|Combinar con JSON
Автоперевод предложения (отправляется в MyMemory)|Automatically translate sentences (sent to MyMemory)|Sätze automatisch übersetzen (an MyMemory gesendet)|Traduire automatiquement les phrases (envoyées à MyMemory)|Traducir oraciones automáticamente (se envían a MyMemory)
Email для MyMemory (лимит 50 000 символов/сутки)|Email for MyMemory (50,000 characters/day)|E-Mail für MyMemory (50.000 Zeichen/Tag)|E-mail pour MyMemory (50 000 caractères/jour)|Correo para MyMemory (50 000 caracteres/día)
Подготовить офлайн|Prepare for offline use|Offline-Nutzung vorbereiten|Préparer le mode hors ligne|Preparar uso sin conexión
Словарь: англо-русские данные англоязычного Викисловаря (kaikki.org, пакет @langle/en-ru), лицензия CC BY-SA 4.0; данные отобраны и сокращены. Файл lib/DICT-LICENSE.txt.|Offline English–Russian dictionary: selected and edited Wiktionary data (kaikki.org, @langle/en-ru), CC BY-SA 4.0. See lib/DICT-LICENSE.txt.|Offline-Wörterbuch Englisch–Russisch: ausgewählte Wiktionary-Daten (kaikki.org, @langle/en-ru), CC BY-SA 4.0. Siehe lib/DICT-LICENSE.txt.|Dictionnaire hors ligne anglais–russe : données Wiktionnaire sélectionnées (kaikki.org, @langle/en-ru), CC BY-SA 4.0. Voir lib/DICT-LICENSE.txt.|Diccionario sin conexión inglés–ruso: datos seleccionados de Wikcionario (kaikki.org, @langle/en-ru), CC BY-SA 4.0. Consulta lib/DICT-LICENSE.txt.
Синхронизация iPhone ↔ iPad: «Скачать JSON» на одном устройстве → AirDrop или iCloud Drive → «Объединить с JSON» на другом. Побеждает более свежая версия карточек и текстов, удаления тоже переносятся.|To transfer data, download JSON on one device and merge it on the other. The latest updates and deletions are carried over.|Lade JSON auf einem Gerät herunter und führe es auf dem anderen zusammen. Neuere Änderungen und Löschungen werden übernommen.|Télécharge le JSON sur un appareil et fusionne-le sur l’autre. Les dernières modifications et suppressions sont reprises.|Descarga el JSON en un dispositivo y combínalo en el otro. Se aplican los cambios y eliminaciones más recientes.
Установка|Installation|Installation|Installation|Instalación
На iPhone/iPad открой опубликованный HTTPS-адрес приложения в Safari и выбери «Поделиться» → «На экран Домой». Для автономного режима после первой загрузки используется service worker.|On iPhone or iPad, open the app in Safari and choose Share → Add to Home Screen. Open it online once before using it offline.|Öffne die App in Safari auf iPhone oder iPad und wähle Teilen → Zum Home-Bildschirm. Öffne sie einmal online, bevor du sie offline nutzt.|Sur iPhone ou iPad, ouvre l’app dans Safari puis choisis Partager → Sur l’écran d’accueil. Ouvre-la une première fois en ligne.|En iPhone o iPad, abre la app en Safari y selecciona Compartir → Añadir a pantalla de inicio. Ábrela una vez con conexión.
Разделы|Sections|Bereiche|Sections|Secciones
Чтение|Reading|Lesen|Lecture|Lectura
Словарь|Vocabulary|Wortschatz|Vocabulaire|Vocabulario
Библиотека|Library|Bibliothek|Bibliothèque|Biblioteca
Слово|Word|Wort|Mot|Palabra
Выражение|Phrase|Ausdruck|Expression|Expresión
Закрыть|Close|Schließen|Fermer|Cerrar
🔊 Слово|🔊 Word|🔊 Wort|🔊 Mot|🔊 Palabra
🔊 Контекст|🔊 Context|🔊 Kontext|🔊 Contexte|🔊 Contexto
＋ Сохранить|＋ Save|＋ Speichern|＋ Enregistrer|＋ Guardar
✓ Сохранено|✓ Saved|✓ Gespeichert|✓ Enregistré|✓ Guardado
✓ Слово сохранено без перевода|✓ Word saved without translation|✓ Wort ohne Übersetzung gespeichert|✓ Mot enregistré sans traduction|✓ Palabra guardada sin traducción
Сохранение…|Saving…|Wird gespeichert…|Enregistrement…|Guardando…
В словаре|In your vocabulary|Im Wortschatz|Dans ton vocabulaire|En tu vocabulario
Сохранение не подтверждено|Save not confirmed|Speichern nicht bestätigt|Enregistrement non confirmé|Guardado sin confirmar
✎ Перевод|✎ Edit translation|✎ Übersetzung bearbeiten|✎ Modifier la traduction|✎ Editar traducción
↻ Онлайн|↻ Translate online|↻ Online übersetzen|↻ Traduire en ligne|↻ Traducir en línea
Перевести предложение|Translate sentence|Satz übersetzen|Traduire la phrase|Traducir oración
Карточка словаря|Vocabulary card|Lernkarte|Fiche de vocabulaire|Tarjeta de vocabulario
Слово или выражение|Word or phrase|Wort oder Ausdruck|Mot ou expression|Palabra o expresión
Перевод|Translation|Übersetzung|Traduction|Traducción
Пример / контекст|Example / context|Beispiel / Kontext|Exemple / contexte|Ejemplo / contexto
Заметка / ассоциация|Note / association|Notiz / Assoziation|Note / association|Nota / asociación
Тема|Topic|Thema|Thème|Tema
Например: Анестезия|Example: Anaesthesia|Beispiel: Anästhesie|Exemple : Anesthésie|Ejemplo: Anestesia
Отмена|Cancel|Abbrechen|Annuler|Cancelar
Сохранить|Save|Speichern|Enregistrer|Guardar
Каждая строка: английский термин, TAB, русский перевод. Дубликаты пропускаются.|Each line: term, tab, translation. Duplicates are skipped.|Pro Zeile: Begriff, Tabulator, Übersetzung. Duplikate werden übersprungen.|Chaque ligne : terme, tabulation, traduction. Les doublons sont ignorés.|Cada línea: término, tabulador, traducción. Se omiten los duplicados.
Выбрать TXT|Choose TXT|TXT auswählen|Choisir un TXT|Elegir TXT
Импортировать|Import|Importieren|Importer|Importar
слов|words|Wörter|mots|palabras
Из личного словаря|From your vocabulary|Aus deinem Wortschatz|Dans ton vocabulaire|De tu vocabulario
Для нового слова нужен онлайн-перевод или ручной ввод.|Translate online or enter a translation manually.|Übersetze online oder gib eine Übersetzung ein.|Traduis en ligne ou saisis une traduction.|Traduce en línea o introduce una traducción.
Переводим…|Translating…|Wird übersetzt…|Traduction…|Traduciendo…
MyMemory • машинный перевод|MyMemory • machine translation|MyMemory • maschinelle Übersetzung|MyMemory • traduction automatique|MyMemory • traducción automática
Перевод предложения…|Translating sentence…|Satz wird übersetzt…|Traduction de la phrase…|Traduciendo la oración…
Перевод недоступен:|Translation unavailable:|Übersetzung nicht verfügbar:|Traduction indisponible :|Traducción no disponible:
Сервис перевода недоступен|Translation service unavailable|Übersetzungsdienst nicht verfügbar|Service de traduction indisponible|Servicio de traducción no disponible
Озвучивание недоступно|Speech unavailable|Sprachausgabe nicht verfügbar|Lecture audio indisponible|Lectura en voz alta no disponible
Не удалось воспроизвести озвучивание. Проверь доступность английского голоса на устройстве.|Playback failed. Check the available voices on your device.|Wiedergabe fehlgeschlagen. Prüfe die verfügbaren Stimmen auf deinem Gerät.|Échec de la lecture. Vérifie les voix disponibles sur ton appareil.|Error de reproducción. Comprueba las voces disponibles en tu dispositivo.
Добавь текст|Add some text|Füge Text hinzu|Ajoute du texte|Añade texto
Дождись окончания OCR|Wait for recognition to finish|Warte auf das Ende der Texterkennung|Attends la fin de la reconnaissance|Espera a que termine el reconocimiento
Выдели слово или фразу в тексте|Select a word or phrase in the text|Markiere ein Wort oder einen Ausdruck|Sélectionne un mot ou une expression|Selecciona una palabra o expresión
Продолжить|Continue|Fortsetzen|Continuer|Continuar
Удалить|Delete|Löschen|Supprimer|Eliminar
Изменить|Edit|Bearbeiten|Modifier|Editar
Перевести|Translate|Übersetzen|Traduire|Traducir
Ничего не найдено.|No results.|Keine Ergebnisse.|Aucun résultat.|Sin resultados.
Словарь пока пуст. Нажми на незнакомое слово при чтении.|Your vocabulary is empty. Tap a word while reading.|Dein Wortschatz ist leer. Tippe beim Lesen auf ein Wort.|Ton vocabulaire est vide. Touche un mot en lisant.|Tu vocabulario está vacío. Toca una palabra al leer.
Здесь появятся прочитанные тексты.|Your texts will appear here.|Deine Texte erscheinen hier.|Tes textes apparaîtront ici.|Tus textos aparecerán aquí.
Выучено|Learned|Gelernt|Appris|Aprendido
Повторить|Review|Wiederholen|Réviser|Repasar
В процессе|Learning|In Arbeit|En cours|En aprendizaje
Нет карточек для выбранного режима|No cards for this mode|Keine Karten für diesen Modus|Aucune fiche pour ce mode|No hay tarjetas para este modo
Тренировка завершена!|Practice complete!|Übung abgeschlossen!|Entraînement terminé !|¡Práctica terminada!
Следующие сроки повторения сохранены.|Review dates have been saved.|Die Wiederholungstermine wurden gespeichert.|Les dates de révision ont été enregistrées.|Se guardaron las próximas fechas de repaso.
Что ты слышишь?|What do you hear?|Was hörst du?|Qu’entends-tu ?|¿Qué oyes?
🔊 Прослушать|🔊 Listen|🔊 Anhören|🔊 Écouter|🔊 Escuchar
Напиши слово на языке текста|Type the word in the text language|Schreib das Wort in der Textsprache|Écris le mot dans la langue du texte|Escribe la palabra en el idioma del texto
Проверить|Check|Prüfen|Vérifier|Comprobar
Показать перевод|Show translation|Übersetzung anzeigen|Afficher la traduction|Mostrar traducción
Показать ответ|Show answer|Antwort anzeigen|Afficher la réponse|Mostrar respuesta
Правильно!|Correct!|Richtig!|Correct !|¡Correcto!
Проверь правильный ответ|Check the correct answer|Sieh dir die richtige Antwort an|Vérifie la bonne réponse|Comprueba la respuesta correcta
🔊 Произношение|🔊 Pronunciation|🔊 Aussprache|🔊 Prononciation|🔊 Pronunciación
Не помню · 10 мин|Forgot · 10 min|Vergessen · 10 Min.|Oublié · 10 min|No recuerdo · 10 min
Трудно|Hard|Schwer|Difficile|Difícil
Знаю|I know it|Gewusst|Je le sais|Lo sé
Последние 7 дней|Last 7 days|Letzte 7 Tage|7 derniers jours|Últimos 7 días
Нужен интернет.|Internet connection required.|Internetverbindung erforderlich.|Connexion Internet requise.|Se requiere conexión a Internet.
Загрузка модели распознавания…|Loading recognition model…|Texterkennungsmodell wird geladen…|Chargement du modèle de reconnaissance…|Cargando el modelo de reconocimiento…
Распознавание завершено. Проверь текст и нажми «Начать читать».|Recognition complete. Check the text and start reading.|Texterkennung abgeschlossen. Prüfe den Text und beginne zu lesen.|Reconnaissance terminée. Vérifie le texte puis commence à lire.|Reconocimiento terminado. Comprueba el texto y empieza a leer.
Читаем файл…|Reading file…|Datei wird gelesen…|Lecture du fichier…|Leyendo archivo…
Исправлено вручную|Edited manually|Manuell bearbeitet|Modifié manuellement|Editado manualmente
Выбрано вручную|Selected manually|Manuell ausgewählt|Sélectionné manuellement|Seleccionado manualmente
Разрешить отправку в онлайн-сервисы выбранных слов, фраз и предложений, в которых они встретились? Перевод: MyMemory. Значения, транскрипция и базовая форма: Free Dictionary API. Скриншоты и весь текст не отправляются.|Allow selected words, phrases and sentences to be sent to MyMemory for translation and English words to Free Dictionary API for definitions? Screenshots and whole texts are not sent.|Dürfen ausgewählte Wörter, Ausdrücke und Sätze zur Übersetzung an MyMemory und englische Wörter für Definitionen an Free Dictionary API gesendet werden? Screenshots und ganze Texte werden nicht gesendet.|Autoriser l’envoi des mots, expressions et phrases sélectionnés à MyMemory et des mots anglais à Free Dictionary API ? Les captures et textes complets ne sont pas envoyés.|¿Permitir el envío de palabras, expresiones y oraciones seleccionadas a MyMemory y de palabras inglesas a Free Dictionary API? No se envían capturas ni textos completos.
`.trim().split('\n')) {
  const [label, ...translations] = row.split('|');
  UI_MESSAGES.set(label, translations);
}
