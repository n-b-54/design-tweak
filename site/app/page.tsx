import { CodeBlock } from "@/components/code-block";
import { InstallCommand } from "@/components/install-command";
import { Showcase } from "@/components/showcase";
import { Tools } from "@/components/tools";
import { installText, PACKAGE } from "@/lib/install";

const REPO = "https://github.com/n-b-54/design-tweak";

const fn = (s: string) => <span className="tok-fn">{s}</span>;
const kw = (s: string) => <span className="tok-kw">{s}</span>;
const str = (s: string) => <span className="tok-str">{s}</span>;
const num = (s: string) => <span className="tok-const">{s}</span>;

const PROMPT_LINES = [
  kw("# Design comments"),
  "",
  kw("### Laptop only (1280–1728px)"),
  "",
  <>{num("1.")} Cards need more gap between them on laptop</>,
  <>{fn("   - Element:")} cards › grid in block {str("`cardGrid`")}</>,
  <>{fn("   - Selector:")} {str("`section.app-cards > div.app-cards__grid`")}</>,
  <>{fn("   - Tags:")} <span className="tok-tag">#spacing</span></>,
  <>{fn("   - Seen at:")} Laptop (1440px wide)</>,
];

const STEPS = [
  {
    title: "Add the package",
    body: "Install it as a dev dependency.",
    code: (
      <CodeBlock
        icon="terminal"
        title="Terminal"
        copyLabel="Copy install command"
        copy={installText("npm")}
        lines={[
          <>
            <span className="tok-muted">$</span> {fn("npm")} install{num(" -D")} {str(PACKAGE)}
          </>,
        ]}
      />
    ),
  },
  {
    title: "Run init",
    body: "Wires the overlay into app/layout.tsx, adds the API routes, and creates .comments/ and design-tools.config.ts.",
    code: (
      <CodeBlock
        icon="terminal"
        title="Terminal"
        copyLabel="Copy init command"
        copy="npx design-tweak init"
        lines={[
          <>
            <span className="tok-muted">$</span> {fn("npx")} design-tweak init
          </>,
        ]}
      />
    ),
  },
  {
    title: "Optional: tune your config",
    body: "Breakpoints are detected automatically from your CSS and tokens.json. Edit design-tools.config.ts only if you want custom labels or agent notes.",
    code: (
      <CodeBlock
        icon="file-code"
        title="design-tools.config.ts"
        copyLabel="Copy config"
        numbered
        lines={[
          <>{kw("import")} {"{"} {num("defineConfig")} {"}"} {kw("from")} {str('"design-tweak/config"')}</>,
          "",
          <>{kw("export")} {kw("default")} {fn("defineConfig")}({"{"}</>,
          <>  {fn("classPrefix")}: {str('"app-"')},</>,
          <>  {fn("tokenGroups")}: {"{"} {fn("space")}: {str('"Space"')}, {fn("type")}: {str('"Type"')} {"}"},</>,
          "})",
        ]}
      />
    ),
  },
];

export default function Home() {
  return (
    <>
      <header className="nav">
        <div className="container nav__inner">
          <div className="nav__left">
            <a className="nav__logo" href="#top">
              Design Tweak
            </a>
            <nav className="nav__links" aria-label="Sections">
              <a href="#tools">Tools</a>
              <a href="#prompt">Prompt</a>
              <a href="#install">Install</a>
            </nav>
          </div>
          <a className="button" href={REPO}>
            <img src="/assets/icons/nav-github.svg" width={16} height={16} alt="" />
            GitHub
          </a>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="container hero__content">
            <h1 className="hero__title">
              Tweak it in the browser.
              <br /> Your agent writes the code.
            </h1>
            <p className="hero__body">
              A dev overlay for comments, spacing and design tokens. Click any element, make the change, and send
              one clean prompt to your coding agent.
            </p>
            <InstallCommand />
          </div>
        </section>

        <Showcase />
        <Tools />

        <section className="container split" id="prompt">
          <div className="split__copy">
            <h2 className="h2">One prompt, ready to paste</h2>
            <p className="body">
              Every comment and tweak carries its element, selector, breakpoint and tags, so your agent knows exactly
              what to change and where. Copy it, download it as Markdown, or send it to the repo.
            </p>
          </div>
          <CodeBlock icon="terminal" title="Copied prompt" copyLabel="Copy prompt" lines={PROMPT_LINES} />
        </section>

        <section className="section" id="install">
          <div className="container section__inner">
            <h2 className="h2">Install</h2>
            <ol className="steps">
              {STEPS.map((step, i) => (
                <li key={step.title} className="step">
                  <div className="split split--step">
                    <div className="split__copy">
                      <span className="step__num">{String(i + 1).padStart(2, "0")}</span>
                      <h3 className="h4">{step.title}</h3>
                      <p className="small">{step.body}</p>
                    </div>
                    {step.code}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container footer__inner">
          <div className="footer__left">
            <span className="footer__name">Design Tweak</span>
            <ul className="footer__links">
              <li>
                <a href={`${REPO}#readme`}>Docs</a>
              </li>
              <li>
                <a href={`${REPO}/commits/main`}>Changelog</a>
              </li>
            </ul>
          </div>
          <a className="footer__github" href={REPO} aria-label="Design Tweak on GitHub">
            <img src="/assets/icons/footer-github.svg" width={20} height={20} alt="" />
          </a>
        </div>
      </footer>
    </>
  );
}
