import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const p = await browser.newPage();
  p.on("pageerror", console.error);
  await p.addInitScript(
    () =>
      (window.ipc = {
        postMessage: (s) =>
          setTimeout(
            () =>
              window.receive({
                pid: null,
                config: null,
                logs: ["Движок готов · 24 стратегии Flowseal"],
              }),
            30,
          ),
      }),
  );
  p.setDefaultTimeout(2500);
  await p.goto(pathToFileURL("panel.html").href);
  await p.waitForSelector(".cm-line", { timeout: 3500 });
  const line = p.locator(".cm-line").nth(2);
  await line.click();
  if (
    (
      await p.locator(".cm-lineNumbers .cm-activeLineGutter").textContent()
    ).trim() !== "3"
  )
    throw Error("active line");
  await p.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copiedText = text;
        },
      },
      configurable: true,
    }),
  );
  await p.getByLabel("Копировать аргументы", { exact: true }).click();
  await p.locator(".copy-check").waitFor();
  if (!(await p.evaluate(() => window.copiedText?.startsWith("--"))))
    throw Error("clipboard");
  await p.locator(".copy-check").waitFor({ state: "detached" });
  console.log("Active line and copy confirmation OK");

  for (const [width, height] of [
    [1160, 820],
    [1920, 1080],
    [760, 590],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(300);
    await p.screenshot({ path: "../" + width + ".png" });
    console.log(
      width,
      await p.evaluate(() => [
        document.querySelector(".cm-line").innerText,
        ...["article", "aside", "main"].map(
          (n) =>
            document.querySelector(n).scrollWidth -
            document.querySelector(n).clientWidth,
        ),
      ]),
    );
  }
  if (
    (await p.locator("h1").innerText()) !== "Zapret2-GUI" ||
    /PID|v1\.0\.7|Zapret 2/.test(await p.locator("body").innerText())
  )
    throw Error("branding");
  if ((await p.locator(".controls button").count()) !== 3)
    throw Error("window buttons");
  await p.getByLabel("Развернуть окно", { exact: true }).click();
  await p.evaluate(() => window.onMax(true));
  await p.getByLabel("Восстановить размер окна", { exact: true }).click();
  await p.evaluate(() => window.onMax(false));
  await p.getByLabel("Развернуть окно", { exact: true }).waitFor();
  await p.locator(".journal.closed").waitFor();
  if (await p.locator("#entries").isVisible()) throw Error("collapse");
  await p.getByLabel("Открыть журнал", { exact: true }).click();
  await p.getByLabel("Развернуть журнал", { exact: true }).click();
  await p.locator(".journal.full").waitFor();
  if (await p.locator(".workspace").isVisible()) throw Error("workspace");
  await p.keyboard.press("Escape");
  await p.locator(".journal.normal").waitFor();
  await p.locator(".cm-line").first().waitFor();
  console.log("Journal modes OK");

  await p.evaluate(() =>
    window.systemEvent({ installed: "2.0.0", startup: false, latest: "2.0.0" }),
  );
  await p.setViewportSize({ width: 1160, height: 820 });
  await p.getByRole("button", { name: "Релизы Zapret2-GUI" }).click();
  await p.evaluate(() =>
    window.guiUpdate({
      releases: Array.from({ length: 11 }, (_, i) => ({
        tag: i === 0 ? "v0.2.0" : i === 1 ? "v0.1.0" : "v0.0." + (10 - i),
        date: "2026-12-21",
        canInstall: i <= 1,
        newer: i === 0,
        notes:
          i === 0 ? "## Изменения\n- Проверка обновления" : "Предыдущий выпуск",
      })),
    }),
  );
  await p.getByText("• Проверка обновления", { exact: true }).waitFor();
  if ((await p.locator(".release-list").getByRole("radio").count()) !== 10)
    throw Error("release limit");
  await p.locator(".release-list").getByRole("radio").nth(1).check();
  if (
    !(await p
      .getByRole("button", { name: "Установить", exact: true })
      .isEnabled())
  )
    throw Error("reinstall current release");
  const releaseList = p.locator(".release-list");
  const listHeight = await releaseList.evaluate((list) => list.clientHeight);
  await p.evaluate(() =>
    window.guiUpdate({
      releases: [
        {
          tag: "v0.2.0",
          notes: "- Проверка обновления",
          canInstall: true,
          newer: true,
        },
        {
          tag: "v0.1.0",
          notes: "Текущий выпуск",
          canInstall: true,
          newer: false,
        },
        {
          tag: "v0.0.9",
          notes: "Предыдущий выпуск",
          canInstall: false,
          newer: false,
        },
        ...Array.from({ length: 7 }, (_, i) => ({
          tag: "v0.0." + i,
          notes: "",
          canInstall: false,
          newer: false,
        })),
      ].map((release, i) =>
        i === 0
          ? {
              ...release,
              notes:
                release.notes +
                String.fromCharCode(10) +
                Array(100)
                  .fill("Длинное описание")
                  .join(String.fromCharCode(10)),
            }
          : release,
      ),
    }),
  );
  await p.waitForTimeout(260);
  if (
    !(await releaseList.evaluate(
      (list, height) =>
        list.clientHeight === height && list.scrollHeight > height,
      listHeight,
    ))
  )
    throw Error("bounded release list");
  await p.locator(".release-list").getByRole("radio").nth(2).check();
  await p.getByText("Предыдущий выпуск", { exact: true }).waitFor();
  if (
    await p.getByRole("button", { name: "Установить", exact: true }).isEnabled()
  )
    throw Error("unavailable release");
  await p.locator(".release-list").getByRole("radio").first().check();
  if (
    !(await p
      .getByRole("button", { name: "Установить", exact: true })
      .isEnabled())
  )
    throw Error("available release");
  await p.keyboard.press("Escape");
  await p.getByText("Доступно обновление v0.2.0", { exact: true }).waitFor();
  await p.getByLabel("Скрыть уведомление").click();
  await p.locator(".update-notice").waitFor({ state: "detached" });
  await p.getByRole("button", { name: "Релизы Flowseal", exact: true }).click();
  await p.evaluate(() =>
    window.systemEvent({
      flowReleases: [
        {
          tag: "2.1.0",
          date: "2026-12-21",
          notes: "- Профили Flowseal",
          canInstall: true,
          newer: true,
        },
      ],
    }),
  );
  await p.getByText("• Профили Flowseal", { exact: true }).waitFor();
  if (await p.getByText("Проверить снова", { exact: true }).count())
    throw Error("duplicate action");
  await p.keyboard.press("Escape");
  await p.getByLabel("Настройки", { exact: true }).click();
  await p
    .getByText("Автоматические обновления Flowseal", { exact: true })
    .waitFor();
  await p.waitForTimeout(300);
  await p.screenshot({ path: "../settings.png" });
  await p.getByRole("switch", { name: "Экономный режим" }).click();
  await p.locator(".eco").waitFor();
  await p.getByRole("switch", { name: "Экономный режим" }).click();
  await p.keyboard.press("Escape");
  await p
    .locator("nav button")
    .filter({ hasText: /^ALT4$/ })
    .click({ button: "right" });
  await p.getByText("Переименовать", { exact: true }).click();
  await p.getByLabel("Новое название").fill("Домашняя сеть");
  await p.getByRole("button", { name: "Сохранить" }).click();
  await p.getByText("Домашняя сеть", { exact: true }).waitFor();
  await p.getByLabel("Поиск", { exact: true }).fill("ALT4");
  await p.getByText("Домашняя сеть", { exact: true }).waitFor();
  await p.getByLabel("Поиск", { exact: true }).fill("");
  console.log("Settings, alias, search, eco mode OK");
  await p.setViewportSize({ width: 760, height: 590 });

  if (await p.getByRole("button", { name: "Проверить", exact: true }).count())
    throw Error("check button");
  await p.getByText("Профили", { exact: true }).click();
  const sourceName = await p.locator("article h2").innerText();
  await p.locator(".profiles summary").first().click();
  const profileInput = p.locator(".profiles textarea").first();
  const originalProfile = await profileInput.inputValue();
  await profileInput.fill(
    [originalProfile.trimEnd(), "--filter-tcp=443", ""].join(
      String.fromCharCode(10),
    ),
  );
  await p.getByRole("button", { name: "Сохранить", exact: true }).click();
  if ((await p.locator("article h2").innerText()) !== sourceName + " · копия")
    throw Error(
      "profile copy: " +
        (await p.locator("article h2").innerText()) +
        " / " +
        sourceName,
    );
  await p.getByText("ALT2", { exact: true }).click();
  await p.waitForSelector(".cm-line", { timeout: 2000 });
  await p.getByText("Создать копию").click();
  await p.getByText("Сохранить").click({ timeout: 2000 });
  await p.getByText("Изменить", { exact: true }).count();
  await p.getByLabel("Сменить тему").click();
  await p.waitForTimeout(200);
  await p.screenshot({ path: "../light.png" });
  await p.setViewportSize({ width: 1160, height: 820 });
  await p.getByLabel("Заметка", { exact: true }).click();
  await p.locator("textarea:visible").fill("Основной профиль");
  await p.getByRole("button", { name: "Сохранить" }).click();
  await p.locator(".memo").waitFor();
  await p.waitForTimeout(150);
  await p.evaluate(() => {
    window.ipc.postMessage = (s) => {
      window.sent = JSON.parse(s);
    };
    window.receive({
      pid: 777,
      active: { name: "General", args: "test" },
      logs: [],
      config: null,
    });
  });
  await p.locator("nav .badge").waitFor();
  await p.getByText("ALT3", { exact: true }).click();
  await p.getByText("Переключить", { exact: true }).click();
  if (
    await p.evaluate(
      () => window.sent.name !== "ALT3" || window.sent.op !== "start",
    )
  )
    throw Error("switch");
  await p.getByLabel("Поиск", { exact: true }).fill("Основной профиль");
  await p.locator("nav sub").waitFor();
  await p.getByLabel("Поиск", { exact: true }).fill("");
  await p.getByText("Создать копию").click();
  await p.getByText("Сохранить", { exact: true }).click();
  await p.locator("nav .badge").waitFor();
  console.log("Notes, search, active selection, switching and clone OK");
} finally {
  await browser.close();
}
