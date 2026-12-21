import {
  Maximize2,
  Minimize2,
  X,
  PanelBottomClose,
  NotebookPen,
} from "lucide-react";
import { Modal, Textarea } from "@mantine/core";
import { memo, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  MantineProvider,
  Button,
  ActionIcon,
  TextInput,
  SegmentedControl,
  Tooltip,
} from "@mantine/core";
import CodeMirror from "@uiw/react-codemirror";
import { EditorView } from "@codemirror/view";
import {
  StreamLanguage,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  Search,
  Star,
  Plus,
  ChevronRight,
  Sun,
  Moon,
  Play,
  Square,
  Copy,
  Terminal,
  Trash2,
  Undo2,
  Pencil,
  ChevronUp,
  ChevronDown,
  Save,
  Command,
  Check,
  FileCode2,
  Clipboard,
  Orbit,
} from "lucide-react";
import { Settings } from "lucide-react";
import { Switch } from "./switch";
import initial from "./catalog.json";
const extensions = [
  EditorView.lineWrapping,
  StreamLanguage.define({
    token(s) {
      if (s.match(/^--(?:new|name|template)\b/)) return "keyword";
      if (s.match(/^--[\w-]+/)) return "propertyName";
      if (s.match(/^=/)) return "operator";
      s.skipToEnd();
      return "string";
    },
  }),
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: tags.keyword, color: "var(--pink)", fontWeight: "bold" },
      { tag: tags.propertyName, color: "var(--sky)" },
      { tag: tags.string, color: "var(--mint)" },
      { tag: tags.operator, color: "var(--dim)" },
    ]),
  ),
];
const seed = initial[0].args
  .split("--template=")[0]
  .split("\n")
  .filter((a) => a.startsWith("--lua-init="))
  .join("\n");
function Icon({
  label,
  click,
  children,
  disabled = false,
}: {
  label: string;
  click: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <Tooltip label={label} withArrow openDelay={350}>
      <ActionIcon
        aria-label={label}
        disabled={disabled}
        onClick={click}
        variant="subtle"
      >
        {children}
      </ActionIcon>
    </Tooltip>
  );
}
type Profile = { name: string; args: string; prev?: string };
type Config = {
  aliases?: Record<string, string>;
  autoCheck?: boolean;
  autoInstall?: boolean;
  eco?: boolean;
  loginTray?: boolean;
  closeTray?: boolean;
  collapse?: boolean;
  mine: Profile[];
  stars: string[];
  selected: string;
  dark: boolean;
  notes?: Record<string, string>;
};
type Message = {
  active?: Profile;
  recent?: string[];
  config: Config | null;

  logs: string[];
};
declare global {
  interface Window {
    systemEvent: (s: {
      flowReleases?: GuiRelease[];
      installed?: string;
      profiles?: Profile[];
      startup?: boolean;
      startupError?: string;
      latest?: string;
      newer?: boolean;
      staged?: boolean;
      rollback?: boolean;
      error?: string;
      smoke?: boolean;
      last?: number;
    }) => void;
    guiUpdate: (result: { releases?: GuiRelease[]; error?: string }) => void;
    onMax: (value: boolean) => void;
    ipc: { postMessage: (s: string) => void };
    receive: (s: Message) => void;
  }
}
async function copyArguments(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Embedded WebView content may lack Clipboard API permission.
  }
  const input = document.createElement("textarea");
  input.value = text;
  input.style.cssText = "position:fixed;opacity:0;pointer-events:none";
  const focus = document.activeElement;
  document.body.append(input);
  try {
    input.select();
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
  } finally {
    input.remove();
    if (focus instanceof HTMLElement) focus.focus({ preventScroll: true });
  }
}
declare const __APP_VERSION__: string;
function send(op: string, data = {}) {
  window.ipc.postMessage(JSON.stringify({ op, ...data }));
}
const base: Config = {
  mine: [],
  stars: [],
  selected: "General",
  dark: true,
};
const Editor = memo(function Editor({
  value,
  edit,
  draft,
}: {
  value: string;
  edit: boolean;
  draft: React.Dispatch<React.SetStateAction<Profile | null>>;
}) {
  return (
    <CodeMirror
      height="100%"
      theme="none"
      extensions={extensions}
      value={value}
      readOnly={!edit}
      basicSetup={{
        foldGutter: false,
        highlightActiveLine: !!edit,
        highlightActiveLineGutter: true,
        autocompletion: false,
      }}
      onChange={(v) => {
        if (edit) draft((prev) => (prev ? { ...prev, args: v } : null));
      }}
    />
  );
});
type GuiRelease = {
  tag: string;
  date: string | null;
  notes: string;
  canInstall: boolean;
  newer: boolean;
};
function App() {
  const [live, liveSet] = useState<Profile | null>(null),
    [max, setMax] = useState(false),
    [note, setNote] = useState<string | null>(null);
  const [cfg, set] = useState(base),
    [logs, log] = useState<string[]>([]),
    [query, search] = useState(""),
    [edit, draft] = useState<Profile | null>(null),
    [original, source] = useState(""),
    [code, show] = useState(true),
    [ready, loaded] = useState(false);
  const { mine, stars, selected, dark } = cfg;
  const [recent, remember] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<Profile[]>(initial);
  const [settings, openSettings] = useState(false),
    [startup, setStartup] = useState(false),
    [startBusy, setStartBusy] = useState(false),
    [startError, setStartError] = useState("");
  const [version, setVersion] = useState("2.0.0"),
    [status, setStatus] = useState("Проверка по запросу"),
    [available, setAvailable] = useState(""),
    [busy, setBusy] = useState(false),
    [staged, setStaged] = useState(false);
  const [menu, context] = useState<{
      name: string;
      x: number;
      y: number;
    } | null>(null),
    [target, rename] = useState(""),
    [label, setLabel] = useState("");
  const [flowOpen, setFlowOpen] = useState(false),
    [flowReleases, setFlowReleases] = useState<GuiRelease[]>([]),
    [flowTag, setFlowTag] = useState("");
  const [guiOpen, setGuiOpen] = useState(false),
    [guiReleases, setGuiReleases] = useState<GuiRelease[]>([]),
    [selectedTag, selectTag] = useState(""),
    [dismissedUpdate, dismissUpdate] = useState("");
  const [guiBusy, setGuiBusy] = useState(false),
    [guiStatus, setGuiStatus] = useState("");
  const latestUpdate = guiReleases.find(
    (release) => release.canInstall && release.newer,
  );
  const visibleReleases = flowOpen ? flowReleases : guiReleases;
  const visibleTag = flowOpen ? flowTag : selectedTag;
  const selectedUpdate = visibleReleases.find(
    (release) => release.tag === visibleTag,
  );
  const [flowListRequested, requestFlowList] = useState(false);
  function openFlowReleases() {
    setFlowOpen(true);
    requestFlowList(true);
  }
  useEffect(() => {
    if (!flowOpen || busy || !flowListRequested) return;
    requestFlowList(false);
    setBusy(true);
    setStatus("Загружаем релизы…");
    send("updates", { list: true });
  }, [flowOpen, busy, flowListRequested]);
  function loadGuiReleases() {
    setGuiBusy(true);
    setGuiStatus("Загружаем релизы…");
    send("guiUpdate");
  }
  function openGuiReleases() {
    setGuiOpen(true);
    if (!guiBusy && !guiReleases.length) loadGuiReleases();
  }
  const aliases = cfg.aliases ?? {};
  function display(id: string) {
    return Object.hasOwn(aliases, id) ? aliases[id] : id;
  }
  function applyLabel(text: string) {
    const a = { ...aliases, [target]: text };
    if (text === target) delete a[target];
    update({ aliases: a });
    rename("");
  }
  function check(install: boolean) {
    setBusy(true);
    setStatus(install ? "Загрузка и проверка комплекта…" : "Проверяем GitHub…");
    send("updates", { install });
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (
        e.ctrlKey &&
        e.code === "KeyK" &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault();
        document
          .querySelector<HTMLInputElement>('input[aria-label="Поиск"]')
          ?.select();
      }
      if (e.key === "Escape") context(null);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  const all: Profile[] = [...mine, ...catalog];
  const labelError = !label.trim()
    ? "Укажите название"
    : all.some(
          (p) =>
            p.name !== target &&
            [p.name, display(p.name)].some(
              (t) => t.toLowerCase() === label.trim().toLowerCase(),
            ),
        )
      ? "Такое название уже есть"
      : "";
  const current =
    all.find((p) => p.name === selected) ?? (catalog[0] as Profile);
  const custom = mine.includes(current);
  const active = edit ?? current;
  function update(p: Partial<Config>) {
    const config = { ...cfg, ...p };
    set(config);
    send("save", { config });
  }
  useEffect(() => {
    let last = 0,
      first = true,
      smoke = false;
    window.systemEvent = (s) => {
      if (s.flowReleases) {
        const releases = s.flowReleases.slice(0, 10);
        setBusy(false);
        setFlowReleases(releases);
        setFlowTag((previous) =>
          releases.some((release) => release.tag === previous)
            ? previous
            : ((releases.find((release) => release.canInstall) ?? releases[0])
                ?.tag ?? ""),
        );
        setStatus(
          releases.length ? "" : "Релизы Flowseal пока не опубликованы",
        );
      }
      if (s.installed) {
        last = s.last ?? 0;
        if (last)
          setStatus(
            "Последняя проверка · " +
              new Date(last * 1000).toLocaleString("ru"),
          );
        setVersion(s.installed);
        smoke = !!s.smoke;
        if (s.profiles?.length) setCatalog(s.profiles);
      }
      if (s.startup !== undefined) {
        setStartup(s.startup);
        setStartBusy(false);
        setStartError(s.startupError || "");
      }
      if (s.latest || s.error || s.rollback) {
        setBusy(false);
        if (s.error) {
          setStatus("Ошибка · " + s.error);
          return;
        }
        setAvailable(s.newer ? s.latest! : "");
        setStaged(!!s.staged || !!s.rollback);
        const message = s.rollback
          ? "Встроенная версия будет восстановлена при перезапуске"
          : s.staged
            ? "Flowseal " +
              s.latest +
              " загружен. Перезапустите панель для применения."
            : s.newer
              ? "Доступна версия " + s.latest
              : "Установлена актуальная версия · " +
                new Date().toLocaleString("ru");
        setStatus(message);
        log((old) =>
          [new Date().toLocaleTimeString("ru") + "  " + message, ...old].slice(
            0,
            120,
          ),
        );
      }
    };

    window.guiUpdate = (r) => {
      setGuiBusy(false);
      if (r.error) {
        setGuiStatus(r.error);
        return;
      }
      const releases = (r.releases ?? []).slice(0, 10);
      setGuiReleases(releases);
      selectTag((previous) =>
        releases.some((release) => release.tag === previous)
          ? previous
          : ((releases.find((release) => release.canInstall) ?? releases[0])
              ?.tag ?? ""),
      );
      setGuiStatus(releases.length ? "" : "Релизы пока не опубликованы");
    };
    window.onMax = setMax;
    window.receive = (s) => {
      if (
        s.config &&
        Array.isArray(s.config.mine) &&
        s.config.mine.every(
          (p) => typeof p?.name === "string" && typeof p.args === "string",
        ) &&
        Array.isArray(s.config.stars)
      )
        set(s.config);
      if (first) {
        first = false;
        if (!smoke) loadGuiReleases();
        setJournal(s.config?.collapse === false ? "normal" : "closed");
        if (
          !smoke &&
          s.config?.autoCheck !== false &&
          Date.now() - last * 1000 > 86400000
        )
          check(!!s.config?.autoInstall);
      }
      loaded(true);

      if ("active" in s) liveSet(s.active ?? null);
      if (s.recent) remember(s.recent);
      log((old) =>
        [
          ...s.logs
            .map((a) => new Date().toLocaleTimeString("ru") + "  " + a)
            .reverse(),
          ...old,
        ].slice(0, 120),
      );
    };
    send("load");
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  function begin(p: Profile, replace = false) {
    source(replace ? p.name : "");
    draft({ ...p, prev: replace ? p.prev : undefined });
    show(true);
  }
  const name = active.name.trim();
  const invalid = active.args
    .split("\n")
    .findIndex((a) => a.trim() && !a.trim().startsWith("--"));
  const error = !name
    ? "Введите название"
    : edit &&
        all.some(
          (p) =>
            p.name !== original &&
            [p.name, display(p.name)].some(
              (t) => t.toLowerCase() === name.toLowerCase(),
            ),
        )
      ? "Это имя уже занято"
      : !active.args.trim()
        ? "Добавьте аргументы"
        : invalid >= 0
          ? "Строка " + (invalid + 1) + " должна начинаться с --"
          : "";
  function save() {
    const item = {
      name,
      args: active.args,
      prev: original ? current.args : undefined,
    };
    update({
      mine: [item, ...mine.filter((p) => p.name !== original)],
      selected: name,
      aliases:
        original && original !== name
          ? Object.fromEntries(
              Object.entries(aliases).filter(([k]) => k !== original),
            )
          : aliases,
      notes: renameNotes(original, name),
      stars: stars.map((n) => (n === original ? name : n)),
    });
    draft(null);
    search("");
  }
  const notes = cfg.notes ?? {};
  const noteOf = (name: string) =>
    Object.hasOwn(notes, name) ? notes[name] : "";
  function renameNotes(old: string, next: string) {
    const result = { ...notes };
    if (old && Object.hasOwn(result, old)) {
      const val = result[old];
      delete result[old];
      if (next) return { ...result, [next]: val };
    }
    return result;
  }
  const matches = all.filter((p) =>
    (p.name + " " + display(p.name) + " " + noteOf(p.name))
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  const recentItems = recent.flatMap((n) =>
    matches.filter(
      (p) => p.name === n && !stars.includes(n) && !mine.includes(p),
    ),
  );
  const groups = [
    ["Избранное", matches.filter((p) => stars.includes(p.name))],
    [
      "Мои стратегии",
      matches.filter((p) => mine.includes(p) && !stars.includes(p.name)),
    ],
    ["Недавние", recentItems],
    [
      "Flowseal",
      matches.filter(
        (p) =>
          !mine.includes(p) &&
          !stars.includes(p.name) &&
          !recentItems.includes(p),
      ),
    ],
  ] as const;
  const fav = stars.includes(current.name);
  const profileParts = active.args.split(/^(--new[ \t]*\r?)$/m);
  const sections = profileParts.flatMap((text, index) => {
    if (index % 2 !== 0) return [];
    const name = text.match(/^--name=(.+)$/m)?.[1];
    return name ? [{ text, index, name }] : [];
  });
  function focusProfile() {
    if (edit) return;
    source(custom ? current.name : "");
    draft({
      ...current,
      name: custom ? current.name : display(current.name) + " · копия",
      prev: custom ? current.prev : undefined,
    });
  }
  function editProfile(index: number, value: string) {
    const next = [...profileParts];
    next[index] =
      (index > 0 && !value.startsWith("\n") ? "\n" : "") +
      value +
      (index < next.length - 1 && !value.endsWith("\n") ? "\n" : "");
    draft((previous) =>
      previous ? { ...previous, args: next.join("") } : previous,
    );
  }

  const [journal, setJournal] = useState<"closed" | "normal" | "full">(
      "closed",
    ),
    [copied, mark] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && journal === "full" && note === null)
        setJournal("normal");
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [journal, note]);
  const locked = !!edit || !ready;
  const same = live?.name === current.name && live.args === current.args;
  useEffect(() => {
    document.querySelector(".chosen")?.scrollIntoView({ block: "nearest" });
  }, [selected, ready]);
  return (
    <MantineProvider forceColorScheme={dark ? "dark" : "light"}>
      <div className={cfg.eco ? "eco" : ""}>
        <div className="aurora" aria-hidden="true">
          <div />
          <div />
          <div />
        </div>
        <main className={max ? "maximized" : ""}>
          {!max &&
            ["n", "s", "e", "w", "ne", "nw", "se", "sw"].map((d) => (
              <div
                key={d}
                className={"edge " + d}
                onMouseDown={(e) => {
                  if (e.button === 0) send("resize", { dir: d });
                }}
              />
            ))}
          <Modal
            opened={note !== null}
            onClose={() => setNote(null)}
            title={"Заметка · " + display(current.name)}
            radius="xl"
            centered
          >
            <Textarea
              autoFocus
              autosize
              minRows={4}
              maxRows={9}
              maxLength={500}
              placeholder="Например, для какого провайдера подходит стратегия"
              value={note ?? ""}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="row noteActions">
              <Button variant="subtle" onClick={() => setNote("")}>
                Очистить
              </Button>
              <i />
              <Button
                className="run"
                onClick={() => {
                  update({
                    notes: { ...notes, [current.name]: note?.trim() ?? "" },
                  });
                  setNote(null);
                }}
              >
                Сохранить
              </Button>
            </div>
          </Modal>
          <Modal
            opened={settings}
            onClose={() => openSettings(false)}
            title="Настройки"
            size="lg"
            radius="xl"
            centered
            classNames={{ content: "prefs", header: "prefsHead" }}
          >
            <div className="settings">
              <h4>Windows</h4>
              <Switch
                label="Запускать при входе в Windows"
                description="Windows запросит права администратора. Стратегия сама не запустится."
                checked={startup}
                disabled={startBusy}
                onCheckedChange={(checked) => {
                  setStartBusy(true);
                  send("startup", { enabled: checked });
                }}
              />
              {startError && <span className="error">{startError}</span>}
              <Switch
                label="При автозапуске сворачивать в трей"
                disabled={!startup}
                checked={!!cfg.loginTray}
                onCheckedChange={(checked) => update({ loginTray: checked })}
              />
              <Switch
                label="Кнопка закрытия сворачивает в трей"
                description="Полностью выйти можно через меню значка в трее."
                checked={!!cfg.closeTray}
                onCheckedChange={(checked) => update({ closeTray: checked })}
              />
              <h4>Автоматические обновления Flowseal</h4>
              <Switch
                label="Проверять GitHub при запуске"
                description="Не чаще одного раза в сутки. Проверяется последний стабильный релиз."
                checked={cfg.autoCheck !== false}
                onCheckedChange={(checked) => update({ autoCheck: checked })}
              />
              <Switch
                label="Автоматически загружать новые версии"
                description="Движок, стратегии и списки применяются при следующем запуске. Пользовательские стратегии сохраняются."
                checked={!!cfg.autoInstall && cfg.autoCheck !== false}
                disabled={cfg.autoCheck === false}
                onCheckedChange={(checked) => update({ autoInstall: checked })}
              />
              <h4>Интерфейс</h4>
              <Switch
                label="Экономный режим"
                description="Упрощает фон и отключает размытие, анимации и переходы."
                checked={!!cfg.eco}
                onCheckedChange={(checked) => update({ eco: checked })}
              />
              <Switch
                label="Открывать журнал свёрнутым"
                checked={cfg.collapse !== false}
                onCheckedChange={(checked) => update({ collapse: checked })}
              />
            </div>
          </Modal>
          {menu && (
            <div
              className="contextMask"
              onClick={() => context(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                context(null);
              }}
            >
              <div
                role="menu"
                className="context"
                style={{ left: menu.x, top: menu.y }}
              >
                <button
                  onClick={() => {
                    rename(menu.name);
                    setLabel(display(menu.name));
                  }}
                >
                  <Pencil />
                  Переименовать
                </button>
                <button
                  onClick={() => {
                    update({
                      stars: stars.includes(menu.name)
                        ? stars.filter((n) => n !== menu.name)
                        : [...stars, menu.name],
                    });
                  }}
                >
                  <Star />
                  {stars.includes(menu.name)
                    ? "Убрать из избранного"
                    : "В избранное"}
                </button>
                <button
                  onClick={() => {
                    update({ selected: menu.name });
                    setNote(noteOf(menu.name));
                  }}
                >
                  <NotebookPen />
                  Заметка
                </button>
                <button
                  onClick={() => {
                    const p = all.find((p) => p.name === menu.name)!;
                    begin({ name: display(p.name) + " · копия", args: p.args });
                  }}
                >
                  <Copy />
                  Создать копию
                </button>
              </div>
            </div>
          )}
          <Modal
            opened={!!target}
            onClose={() => rename("")}
            title="Название стратегии"
            radius="xl"
            centered
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!labelError) applyLabel(label.trim());
              }}
            >
              <TextInput
                data-autofocus
                aria-label="Новое название"
                maxLength={70}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                error={labelError}
                description={"Исходное имя · " + target}
              />
              <div className="row noteActions">
                <Button variant="subtle" onClick={() => applyLabel(target)}>
                  Сбросить
                </Button>
                <i />
                <Button type="submit" className="run" disabled={!!labelError}>
                  Сохранить
                </Button>
              </div>
            </form>
          </Modal>
          <Modal
            opened={guiOpen || flowOpen}
            onClose={() => {
              setGuiOpen(false);
              setFlowOpen(false);
            }}
            title={flowOpen ? "Обновление Flowseal" : "Обновление Zapret2-GUI"}
            size={720}
            radius="xl"
            centered
            classNames={{ content: "prefs", header: "prefsHead" }}
          >
            <div className="release-heading">
              <span>Выберите версию</span>
              <small>
                {flowOpen
                  ? "Flowseal/zapret-discord-youtube"
                  : "rangerxxyy/Zapret2-GUI"}
              </small>
              <small className="release-source">GitHub</small>
            </div>
            {(flowOpen ? status : guiStatus) && (
              <p role="status">{flowOpen ? status : guiStatus}</p>
            )}
            <div
              className="release-list"
              role="radiogroup"
              aria-label={flowOpen ? "Версии Flowseal" : "Версии Zapret2-GUI"}
            >
              {visibleReleases.map((release) => (
                <div
                  className="release-card"
                  data-selected={visibleTag === release.tag}
                  key={release.tag}
                >
                  <label className="release-choice">
                    <span>
                      <strong>{release.tag}</strong>
                      {release.date && (
                        <time dateTime={release.date}>
                          {release.date.slice(0, 10)}
                        </time>
                      )}
                    </span>
                    <input
                      type="radio"
                      name="gui-release"
                      checked={visibleTag === release.tag}
                      onChange={() =>
                        (flowOpen ? setFlowTag : selectTag)(release.tag)
                      }
                    />
                  </label>
                  <div
                    className="release-collapse"
                    aria-hidden={visibleTag !== release.tag}
                  >
                    <div className="release-detail">
                      {release.notes.trim()
                        ? release.notes
                            .split("\n")
                            .map((line, i) =>
                              /^#{1,4} /.test(line) ? (
                                <strong key={i}>
                                  {line.replace(/^#+ /, "")}
                                </strong>
                              ) : (
                                <div key={i}>
                                  {line
                                    .replace(/^- /, "• ")
                                    .replaceAll("\x60", "") || " "}
                                </div>
                              ),
                            )
                        : "Описание отсутствует"}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {selectedUpdate && !selectedUpdate.canInstall && (
              <p className="release-hint">Установка этой версии недоступна.</p>
            )}
            {!flowOpen && selectedUpdate?.canInstall && live && (
              <p className="release-hint">
                Остановите стратегию перед обновлением.
              </p>
            )}
            <div className="release-actions">
              <Button
                disabled={
                  (flowOpen ? busy || staged : guiBusy || !!live) ||
                  !selectedUpdate?.canInstall
                }
                onClick={() => {
                  if (flowOpen) {
                    setBusy(true);
                    setStatus("Загружаем комплект…");
                    send("updates", { tag: flowTag });
                  } else {
                    setGuiBusy(true);
                    setGuiStatus("Загружаем обновление…");
                    send("guiUpdate", { tag: selectedTag });
                  }
                }}
              >
                Установить
              </Button>
            </div>
            {flowOpen && version !== "2.0.0" && !staged && (
              <Button
                variant="subtle"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm("Вернуться к встроенной версии после перезапуска?")
                  )
                    send("rollback");
                }}
              >
                Встроенная версия
              </Button>
            )}
          </Modal>
          <header
            onMouseDown={(e) => {
              if (e.button === 0 && !(e.target as Element).closest("button"))
                send(e.detail === 2 ? "max" : "drag");
            }}
          >
            <div className="brand" aria-hidden="true" />
            <h1>Zapret2-GUI</h1>
            <i />
            <Button
              variant="subtle"
              size="xs"
              aria-label="Релизы Zapret2-GUI"
              onClick={openGuiReleases}
            >
              v{__APP_VERSION__}
              {latestUpdate && (
                <span className="version-dot" aria-hidden="true" />
              )}
            </Button>
            <Button
              variant="subtle"
              size="xs"
              aria-label="Релизы Flowseal"
              onClick={openFlowReleases}
            >
              Flowseal {version}
              {(available || staged) && (
                <span className="version-dot" aria-hidden="true" />
              )}
            </Button>
            <div>
              <Icon label="Настройки" click={() => openSettings(true)}>
                <Settings />
              </Icon>
            </div>
            <Icon label="Сменить тему" click={() => update({ dark: !dark })}>
              {dark ? <Sun /> : <Moon />}
            </Icon>
            <div className="controls">
              <Icon label="В трей" click={() => send("tray")}>
                <PanelBottomClose />
              </Icon>
              <Icon
                label={max ? "Восстановить размер окна" : "Развернуть окно"}
                click={() => send("max")}
              >
                {max ? <Minimize2 /> : <Maximize2 />}
              </Icon>
              <Icon
                label="Закрыть"
                click={() => send(cfg.closeTray ? "tray" : "close")}
              >
                <X />
              </Icon>
            </div>
          </header>
          {latestUpdate && latestUpdate.tag !== dismissedUpdate && (
            <aside
              className="update-notice glass"
              aria-label="Доступно обновление"
            >
              <span>Доступно обновление {latestUpdate.tag}</span>
              <Button size="xs" variant="subtle" onClick={openGuiReleases}>
                Посмотреть
              </Button>
              <Icon
                label="Скрыть уведомление"
                click={() => dismissUpdate(latestUpdate.tag)}
              >
                <X />
              </Icon>
            </aside>
          )}
          <div className="session glass">
            <span
              role="status"
              key={live ? "running" : "stopped"}
              className={live ? "status live" : "status stopped"}
            >
              <span className="run-dot" aria-hidden="true" />
              {live ? "Запущен" : "Остановлен"}
            </span>
            <button
              className="activeName"
              title={display(live?.name ?? current.name)}
              disabled={!live || locked}
              onClick={() => {
                if (live) {
                  search("");
                  update({ selected: live.name });
                  show(true);
                }
              }}
            >
              {display(live?.name ?? current.name)}
            </button>

            <i />
            {live && (
              <Button
                className="stop"
                leftSection={<Square />}
                onClick={() => send("stop")}
              >
                Остановить
              </Button>
            )}
            {!same && (
              <Button
                className="run"
                disabled={locked}
                leftSection={<Play fill="currentColor" />}
                onClick={() =>
                  send("start", { args: current.args, name: current.name })
                }
              >
                {live
                  ? live?.name === current.name
                    ? "Применить"
                    : "Переключить"
                  : "Запустить"}
              </Button>
            )}
          </div>
          <div className="workspace">
            <aside className="glass">
              <div className="row">
                <h2>Стратегии</h2>
                <small>{all.length}</small>
                <i />
                <Icon
                  label="Создать стратегию"
                  disabled={locked}
                  click={() =>
                    begin({
                      name: "",
                      args:
                        "--wf-tcp-out=443\n" +
                        seed +
                        "\n--filter-tcp=443\n--payload=tls_client_hello\n--lua-desync=multisplit:pos=1",
                    })
                  }
                >
                  <Plus />
                </Icon>
              </div>
              <TextInput
                leftSection={<Search />}
                aria-label="Поиск"
                placeholder="Поиск · Ctrl K"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <nav>
                {!matches.length && <p>Нет совпадений</p>}
                {groups.map(
                  ([label, items]) =>
                    items.length > 0 && (
                      <div key={label}>
                        <h4>
                          {label}
                          <i />
                          {items.length}
                        </h4>
                        {items.map((p) => (
                          <button
                            key={p.name}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              if (!locked)
                                context({
                                  name: p.name,
                                  x: Math.min(
                                    e.clientX,
                                    window.innerWidth - 256,
                                  ),
                                  y: Math.min(
                                    e.clientY,
                                    window.innerHeight - 208,
                                  ),
                                });
                            }}
                            disabled={locked}
                            className={current === p ? "chosen" : ""}
                            onClick={() => {
                              update({ selected: p.name });
                              show(true);
                            }}
                          >
                            {stars.includes(p.name) ? (
                              <Star />
                            ) : mine.includes(p) ? (
                              <FileCode2 />
                            ) : (
                              <Orbit />
                            )}
                            <span title={p.name + " · " + noteOf(p.name)}>
                              {display(p.name)}
                              {noteOf(p.name) && <sub>{noteOf(p.name)}</sub>}
                            </span>
                            {live?.name === p.name && (
                              <b className="status live badge">
                                <span className="run-dot" aria-hidden="true" />
                                Запущен
                              </b>
                            )}
                            {current === p && live?.name !== p.name && (
                              <ChevronRight />
                            )}
                          </button>
                        ))}
                      </div>
                    ),
                )}
              </nav>
            </aside>
            <article className="glass">
              <div className="row title">
                {edit ? (
                  <TextInput
                    autoFocus={code}
                    placeholder="Название стратегии"
                    aria-label="Название стратегии"
                    readOnly={!!original && original === live?.name}
                    maxLength={70}
                    value={edit.name}
                    onChange={(e) => draft({ ...edit, name: e.target.value })}
                  />
                ) : (
                  <>
                    <h2 title={current.name}>{display(current.name)}</h2>
                    <Icon
                      label="Заметка"
                      click={() => setNote(noteOf(current.name))}
                    >
                      <NotebookPen />
                    </Icon>
                    <Icon
                      label="Избранное"
                      click={() =>
                        update({
                          stars: fav
                            ? stars.filter((n) => n !== current.name)
                            : [...stars, current.name],
                        })
                      }
                    >
                      <Star fill={fav ? "currentColor" : "none"} />
                    </Icon>
                  </>
                )}
                <i />
                {edit ? (
                  <>
                    <Icon label="Отменить" click={() => draft(null)}>
                      <Undo2 />
                    </Icon>
                    {original && original !== live?.name && (
                      <Icon
                        label="Удалить стратегию"
                        click={() => {
                          if (confirm("Удалить стратегию?")) {
                            update({
                              mine: mine.filter((p) => p !== current),
                              selected: "General",
                              aliases: Object.fromEntries(
                                Object.entries(aliases).filter(
                                  ([k]) => k !== original,
                                ),
                              ),
                              notes: renameNotes(original, ""),
                              stars: stars.filter((n) => n !== original),
                            });
                            draft(null);
                          }
                        }}
                      >
                        <Trash2 />
                      </Icon>
                    )}
                    <Button
                      className="run"
                      disabled={!!error}
                      leftSection={<Save />}
                      onClick={save}
                    >
                      Сохранить
                    </Button>
                  </>
                ) : (
                  <SegmentedControl
                    value={code ? "args" : "profiles"}
                    onChange={(v) => show(v === "args")}
                    data={[
                      { label: "Аргументы", value: "args" },
                      { label: "Профили", value: "profiles" },
                    ]}
                  />
                )}
              </div>
              {!edit && noteOf(current.name) && (
                <button
                  className="memo"
                  title={noteOf(current.name)}
                  onClick={() => setNote(noteOf(current.name))}
                >
                  {noteOf(current.name)}
                </button>
              )}
              <div className="row toolbar">
                {edit ? (
                  <span className={error ? "error" : ""}>
                    {error || "Один аргумент в строке"}
                  </span>
                ) : (
                  <>
                    <Button
                      variant="subtle"
                      disabled={locked}
                      leftSection={<Copy />}
                      onClick={() =>
                        begin({
                          name: display(current.name) + " · копия",
                          args: current.args,
                        })
                      }
                    >
                      Создать копию
                    </Button>
                    {custom && (
                      <Icon
                        label="Изменить"
                        disabled={locked}
                        click={() => begin(current, true)}
                      >
                        <Pencil />
                      </Icon>
                    )}
                    {custom && current.prev && (
                      <Icon
                        label="Вернуть прошлую версию"
                        disabled={locked}
                        click={() =>
                          begin({ ...current, args: current.prev! }, true)
                        }
                      >
                        <Undo2 />
                      </Icon>
                    )}
                  </>
                )}
                <i />
                <Icon
                  label={copied ? "Скопировано" : "Копировать аргументы"}
                  click={async () => {
                    try {
                      await copyArguments(active.args);
                      mark(true);
                      setTimeout(() => mark(false), 1500);
                    } catch {
                      log((old) => ["Выделите текст и нажмите Ctrl+C", ...old]);
                    }
                  }}
                >
                  {copied ? (
                    <Check className="copy-check" aria-hidden="true" />
                  ) : (
                    <Clipboard />
                  )}
                </Icon>
              </div>
              <section className="editor">
                {code ? (
                  <Editor value={active.args} edit={!!edit} draft={draft} />
                ) : (
                  <div className="profiles">
                    {!sections.length && "Нет именованных профилей"}
                    {sections.map((profile) => (
                      <details key={profile.index}>
                        <summary>
                          {profile.name}
                          <small>
                            {profile.text.includes("--filter-udp")
                              ? "UDP"
                              : "TCP"}
                          </small>
                        </summary>
                        <Textarea
                          aria-label={"Аргументы профиля " + profile.name}
                          value={profile.text}
                          onFocus={focusProfile}
                          onChange={(event) =>
                            editProfile(
                              profile.index,
                              event.currentTarget.value,
                            )
                          }
                          autosize
                          minRows={2}
                          maxRows={14}
                          spellCheck={false}
                          className="profile-input"
                        />
                      </details>
                    ))}
                  </div>
                )}
              </section>
              <footer>
                <FileCode2 />
                Строки: {active.args.split("\n").length} <i />
                {edit
                  ? "Редактирование"
                  : custom
                    ? "Моя стратегия"
                    : "Flowseal"}{" "}
                · Профили: {sections.length}
              </footer>
            </article>
          </div>
          <section className={"glass journal " + journal}>
            <div className="row">
              <button
                type="button"
                className="logToggle"
                aria-expanded={journal !== "closed"}
                aria-controls="entries"
                onClick={() =>
                  setJournal(journal === "closed" ? "normal" : "closed")
                }
              >
                <Terminal />
                <strong>Журнал</strong>
                <small>{logs.length}</small>
                {journal === "closed" && (
                  <span>{logs[0]?.slice(8).trim() || "Нет записей"}</span>
                )}
              </button>
              <Icon
                label="Очистить журнал"
                disabled={!logs.length}
                click={() => log([])}
              >
                <Trash2 />
              </Icon>
              <Icon
                label={
                  journal === "full"
                    ? "Вернуть журнал в панель"
                    : "Развернуть журнал"
                }
                click={() => setJournal(journal === "full" ? "normal" : "full")}
              >
                {journal === "full" ? <Minimize2 /> : <Maximize2 />}
              </Icon>
              <Icon
                label={
                  journal === "closed" ? "Открыть журнал" : "Свернуть журнал"
                }
                click={() =>
                  setJournal(journal === "closed" ? "normal" : "closed")
                }
              >
                {journal === "closed" ? <ChevronUp /> : <ChevronDown />}
              </Icon>
            </div>
            <div role="log" id="entries" hidden={journal === "closed"}>
              {!logs.length && <div>Нет записей</div>}
              {logs.map((l, i) => (
                <div
                  key={i}
                  className={/ошибка|error|failed/i.test(l) ? "error" : ""}
                >
                  <time>{l.slice(0, 8)}</time>
                  <span>{l.slice(8).trim()}</span>
                </div>
              ))}
            </div>
          </section>
        </main>
      </div>
    </MantineProvider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
