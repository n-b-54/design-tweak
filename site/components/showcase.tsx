import { Breakpoints, Chevron, Control, Filter, PanelHead } from "./mock";
import { ScaleFrame } from "./scale-frame";

export function Showcase() {
  return (
    <section className="container showcase" aria-label="Product preview">
      <ScaleFrame label="A sample site with the Tweak top bar, the Tweaks panel editing the hero title, and a comment saying More space under the heading">
        <div className="showcase__stage mock" aria-hidden="true">
          <div className="site-wordmark">
            <img src="/assets/icons/sc-wordmark.svg" width={76.0898} height={15.1268} alt="" />
            <span className="site-wordmark__dot" />
          </div>
          <p className="site-nav">Work    Studio    News    Contact</p>
          <p className="site-title">
            We make brands people actually <span>remember.</span>
          </p>
          <div className="site-selection" />
          <p className="site-body">A short supporting paragraph sits below the heading.</p>
          <div className="site-image" />

          <div className="dt-panel dt-topbar">
            <Breakpoints set="sc" />
            <span className="dt-topbar__size">1440 × 962</span>
            <span className="dt-topbar__spacer" />
            <div className="dt-topbar__outbox">
              <span className="dt-btn">Copy prompt</span>
              <span className="dt-btn dt-btn--danger">Clear all</span>
              <span className="dt-btn dt-btn--primary">Send</span>
              <img className="dt-icon-btn" src="/assets/icons/sc-bar-close.svg" width={17.3077} height={17.3077} alt="" />
            </div>
          </div>

          <div className="dt-panel dt-panel--shadow sc-tweaks">
            <PanelHead set="sc" title="Tweaks" />
            <div className="dt-body">
              <div className="dt-toolbar">
                <Filter chips={["Element", "Changes"]} on="Element" />
                <Breakpoints set="sc" />
              </div>
              <div className="dt-section">
                <span className="dt-title">Element</span>
                <div className="dt-selected">
                  <span className="dt-tag">hero__title</span>
                  <span className="dt-select dt-select--auto">
                    <span className="dt-select__sans">Layers</span>
                    <Chevron set="sc" />
                  </span>
                </div>
                <div className="dt-tree">
                  <div className="dt-layer">
                    <span className="dt-layer__caret">▾</span>
                    <span>section</span>
                    <span className="dt-dim">block: hero</span>
                  </div>
                  <div className="dt-layer dt-layer--1">
                    <span className="dt-layer__caret">▾</span>
                    <span>div</span>
                    <span className="dt-dim">hero__container</span>
                  </div>
                  <div className="dt-layer dt-layer--3 is-on">
                    <span className="dt-change">h1</span>
                    <span>hero__title</span>
                  </div>
                  <div className="dt-layer dt-layer--3">
                    <span>p</span>
                    <span className="dt-dim">hero__body</span>
                  </div>
                  <div className="dt-layer dt-layer--2">
                    <span>div</span>
                    <span className="dt-dim">hero__actions</span>
                  </div>
                  <div className="dt-layer dt-layer--1">
                    <span className="dt-layer__caret">▸</span>
                    <span>div</span>
                    <span className="dt-dim">hero__media</span>
                  </div>
                </div>
              </div>
              <div className="dt-section">
                <span className="dt-title">Spacing</span>
                <Control label="Space above" value="space-4" />
                <Control label="Space below" value="space-6" changed />
                <Control label="Inner left" value="space-5" />
                <Control label="Inner right" value="space-5" />
                <span className="dt-title">Type</span>
                <Control label="Size" value="main-2" />
                <Control label="Line height" value="1.1" />
              </div>
            </div>
          </div>

          <div className="dt-panel dt-panel--shadow sc-comment">
            <div className="dt-input">
              <div className="dt-input__tags">
                <span className="dt-tag">hero__title</span>
                <span className="dt-chip dt-chip--tag">Animation</span>
                <span className="dt-chip dt-chip--tag dt-chip--spacing">Spacing</span>
                <span className="dt-chip dt-chip--tag">Sizing</span>
              </div>
              <p className="dt-input__text">More space under the heading</p>
            </div>
            <div className="sc-comment__footer">
              <span className="dt-live">
                <img src="/assets/icons/sc-live-dot.svg" width={5.19231} height={5.19231} alt="" />
                Laptop · 1440px
              </span>
              <span className="sc-comment__keys">⌘↵</span>
              <span className="sc-comment__send">
                <img src="/assets/icons/sc-comment-close.svg" width={26.9056} height={26.9056} alt="" />
              </span>
            </div>
            <span className="sc-comment__close">×</span>
          </div>
        </div>
      </ScaleFrame>
    </section>
  );
}
