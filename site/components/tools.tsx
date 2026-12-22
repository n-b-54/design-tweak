import type { ReactNode } from "react";
import { Breakpoints, Chevron, Filter, Group, Item, PanelHead } from "./mock";

function ToolCard({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <article className="card">
      <div className="card__preview mock mock--card" aria-hidden="true">
        {children}
      </div>
      <div className="card__copy">
        <h3 className="h4">{title}</h3>
        <p className="small">{body}</p>
      </div>
    </article>
  );
}

export function Tools() {
  return (
    <section className="section" id="tools">
      <div className="container section__inner">
        <h2 className="h2">Three tools, one launcher</h2>
        <div className="cards">
          <ToolCard
            title="Comment"
            body="Pin a note to any element. It tags animation, spacing and sizing as you type."
          >
            <div className="dt-panel dt-panel--card-shadow card__panel">
              <PanelHead set="tl" title="Comments" buttons={["minimize-a", "close-a"]} />
              <div className="dt-body">
                <div className="dt-toolbar">
                  <Filter chips={["Animation", "Spacing", "Sizing"]} on="Animation" />
                  <Breakpoints set="tl" />
                </div>
                <div className="dt-section dt-section--tight">
                  <span className="dt-title">Comments</span>
                  <Item dim="hero__title">Fade this in on scroll</Item>
                  <Item dim="card__grid">Cards need more gap between them</Item>
                  <Item dim="hero__body">Make this smaller on mobile</Item>
                  <Item dim="hero__actions">More space under the buttons</Item>
                </div>
              </div>
            </div>
          </ToolCard>

          <ToolCard
            title="Tweak"
            body="Swap the spacing, size or line height token an element uses, at each breakpoint."
          >
            <div className="dt-panel dt-panel--shadow card__panel">
              <PanelHead set="tl" title="Tweaks" />
              <div className="dt-body">
                <div className="dt-toolbar">
                  <Filter chips={["Element", "Changes"]} on="Changes" />
                  <Breakpoints set="tl" />
                </div>
                <div className="dt-section dt-section--tight">
                  <span className="dt-title">Changes</span>
                  <Item dim="hero__title">
                    Space below → <span className="dt-change">space-6</span>
                  </Item>
                  <Item dim="hero__body">
                    Inner left → <span className="dt-change">space-5</span>
                  </Item>
                  <Item dim="all .card">
                    Gap between → <span className="dt-change">space-5</span>
                  </Item>
                  <Item dim="hero__title">
                    Size → <span className="dt-change">main-2</span>
                  </Item>
                </div>
              </div>
            </div>
          </ToolCard>

          <ToolCard title="Tokens" body="Edit the token values themselves and watch the whole page follow.">
            <div className="dt-panel dt-panel--shadow card__panel">
              <PanelHead set="tl" title="Tokens" />
              <div className="dt-body">
                <div className="dt-toolbar">
                  <Filter chips={["Changed"]} on="Changed" />
                  <Breakpoints set="tl" />
                </div>
                <div className="dt-section dt-section--tight">
                  <Group label="Containers" />
                  <Group label="Type: main" />
                  <div className="dt-group dt-group--open">
                    <div className="dt-group__head">
                      <span>Space</span>
                      <Chevron set="tl" />
                    </div>
                    <div className="dt-group__rows">
                      <div className="dt-colhead">
                        <span>Token</span>
                        <Breakpoints set="tl" />
                      </div>
                      <div className="dt-item">
                        <span className="dt-token">
                          <span className="dt-mono">space-4</span>
                          <span className="dt-token__edit">
                            <span className="dt-num">24</span>px
                          </span>
                        </span>
                        <span className="dt-x" style={{ opacity: 0 }}>×</span>
                      </div>
                      <div className="dt-item">
                        <span className="dt-token">
                          <span className="dt-mono dt-change">space-6</span>
                          <span className="dt-token__edit">
                            <span className="dt-num dt-num--edited dt-change">44</span>px
                          </span>
                        </span>
                        <span className="dt-x">×</span>
                      </div>
                    </div>
                  </div>
                  <Group label="Section space" />
                </div>
              </div>
            </div>
          </ToolCard>
        </div>
      </div>
    </section>
  );
}
