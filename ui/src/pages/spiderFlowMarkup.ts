/**
 * Markup for the ANAMIKA confidential-data-flow scrollytelling page.
 *
 * Kept as a raw HTML string rather than JSX for one reason: the diagram is a
 * ~200-line hand-tuned SVG whose value is in the exact coordinates and the
 * per-step `data-*` wiring. Converting every attribute to camelCase JSX would
 * be a large mechanical edit with nothing to gain — nothing here is dynamic,
 * so React never needs to reconcile it.
 *
 * The step choreography (`data-nodes`, `data-paths`, `data-balls`,
 * `data-shell`, `data-gear`, `data-att-x/y`, `data-trust`) is read back by
 * SpiderFlow, which drives the highlighting from an IntersectionObserver.
 * Colours come from `--sf-*` custom properties defined in SpiderOverview.scss,
 * so the page follows the app's light/dark mode.
 *
 * ── ONE SEALED ZONE, ON PURPOSE ──
 * An earlier revision drew the real deployment topology: a buffer confidential
 * VM in one tier, a processing enclave in another, with an enclave-to-enclave
 * attestation handshake between them. That is accurate, and it is the wrong
 * thing to put in front of a reader who is here to answer one question — can
 * anyone see my data. The two-tier version spends five of its ten steps on
 * machinery internal to us, and the handshake step in particular asks the
 * reader to hold two enclaves and a key re-wrap in their head before they have
 * been told why any of it matters.
 *
 * So the story collapses to a single sealed environment. Nothing here is false
 * — the trust boundary genuinely does wrap the whole thing, and every claim
 * below holds for the zone as a whole — it is just told at the altitude the
 * question is asked at. If the internal tiering ever becomes something a reader
 * must know (it would have to become externally observable first), reintroduce
 * it as a disclosure *inside* step 08, not as its own beat.
 */
export const SPIDER_FLOW_MARKUP = String.raw`

<header class="hero">
  <p class="eyebrow">Confidential anonymisation</p>
  <h1>Your data is anonymised somewhere <em>no one can see into.</em></h1>
  <p class="lede">You bring a dataset to be anonymised. ANAMIKA transforms it inside a secured environment where the hardware itself guarantees that <strong>no operator — not us, and not even the cloud administrators</strong> — can reach what you sent. This is what the journey looks like.</p>
  <p class="scrollcue">Scroll to follow your data <span>↓</span></p>
</header>

<main class="scrolly" id="scrolly">

  <!-- ── LEFT: PINNED FLOW ── -->
  <div class="sticky-col">
    <div class="diagram-wrap">
      <div class="frame-bar">
        <span class="lbl">anamika · confidential data flow</span>
        <span class="ctr" id="stepCtr">01 / 10</span>
        <span class="dots"><i></i><i></i><i></i></span>
      </div>

      <svg id="flowsvg" viewBox="0 0 760 720" xmlns="http://www.w3.org/2000/svg" role="img"
        aria-label="Data flow diagram. At the top: you, your browser, and a privacy assistant that sees only a ten-row sample. Below, inside a single sealed trust boundary: the secure environment, the confidential hardware it runs on, the attestation report it signs, and the de-identify and re-encrypt steps. The de-identified result returns to the browser.">
        <defs>
          <filter id="glow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3.5" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <marker id="arr-a" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--brand-orange)" opacity=".8"/>
          </marker>
          <marker id="arr-c" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--coral)" opacity=".8"/>
          </marker>
          <marker id="arr-r" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--rose)" opacity=".8"/>
          </marker>
          <marker id="arr-t" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--teal)" opacity=".8"/>
          </marker>
          <marker id="arr-s" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
            <path d="M1 1l5 2.5-5 2.5z" fill="var(--sky)" opacity=".8"/>
          </marker>
        </defs>

        <!-- THE SEALED ZONE — one boundary, see file header -->
        <rect id="trustZone" class="trust-zone" x="40" y="210" width="680" height="400" rx="20"/>
        <text id="trustLbl" class="trust-lbl" x="56" y="202">sealed · confidential computing</text>

        <!-- TIER LABELS -->
        <text class="tier-lbl" x="40" y="28">Your device</text>
        <text class="tier-lbl tier-enc-lbl" x="286" y="650">No operator can see inside this boundary</text>

        <!-- ENVIRONMENT SHELL -->
        <g id="envShellG">
          <rect class="enc-shell-fill" x="56" y="226" width="648" height="368" rx="16"/>
          <rect class="enc-shell-outline" x="56" y="226" width="648" height="368" rx="16"/>
        </g>

        <!-- ───────── PATHS ───────── -->
        <!-- You -> Browser -->
        <path id="p-user-browser" class="fp teal dim" marker-end="url(#arr-t)" d="M160,83 H292"/>
        <!-- Browser -> privacy assistant (a 10-row sample) -->
        <path id="p-browser-assist" class="fp sky dim" marker-end="url(#arr-s)" d="M472,83 H596"/>
        <!-- Browser opens a secure channel into the environment -->
        <path id="p-browser-env" class="fp teal dim" marker-end="url(#arr-t)" d="M330,126 C330,170 336,198 344,224"/>
        <!-- The environment's report travels back up to the browser -->
        <path id="p-env-report" class="fp amber dim" marker-end="url(#arr-a)" d="M610,330 C650,240 560,140 478,104"/>
        <!-- Encrypted data goes down -->
        <path id="p-browser-data" class="fp coral dim" marker-end="url(#arr-c)" d="M400,126 C400,170 396,198 392,224"/>
        <!-- Inside: the environment rests on hardware and signs a report -->
        <path id="p-env-hw"  class="fp amber dim" d="M368,322 C310,330 250,348 234,362"/>
        <path id="p-env-rep" class="fp amber dim" d="M368,322 C440,330 500,348 526,362"/>
        <!-- Inside: de-identify, then re-encrypt -->
        <path id="p-env-deid" class="fp violet dim" d="M368,322 C368,392 300,432 286,454"/>
        <path id="p-deid-out" class="fp violet dim" d="M365,497 H391"/>
        <!-- The result returns to the browser -->
        <path id="p-out-up" class="fp rose dim" marker-end="url(#arr-r)" d="M477,458 C510,380 500,230 458,130"/>

        <!-- attestation label (repositioned per step) -->
        <text id="lbl-att" class="att-lbl svg-hidden" x="0" y="0">attestation</text>

        <!-- ───────── ANIMATED BALLS ───────── -->
        <circle id="b-user-browser" class="ball" r="5" fill="var(--teal)" filter="url(#glow)"><animateMotion dur="1s" repeatCount="indefinite" rotate="auto"><mpath href="#p-user-browser"/></animateMotion></circle>
        <circle id="b-browser-assist" class="ball" r="4.5" fill="var(--sky)" filter="url(#glow)"><animateMotion dur="1.1s" repeatCount="indefinite" rotate="auto"><mpath href="#p-browser-assist"/></animateMotion></circle>
        <circle id="b-browser-env" class="ball" r="5" fill="var(--teal)" filter="url(#glow)"><animateMotion dur="1.2s" repeatCount="indefinite" rotate="auto"><mpath href="#p-browser-env"/></animateMotion></circle>
        <circle id="b-env-report" class="ball" r="5" fill="var(--brand-orange)" filter="url(#glow)"><animateMotion dur="1.4s" repeatCount="indefinite" rotate="auto"><mpath href="#p-env-report"/></animateMotion></circle>
        <circle id="b-browser-data" class="ball" r="5" fill="var(--coral)" filter="url(#glow)"><animateMotion dur="1.2s" repeatCount="indefinite" rotate="auto"><mpath href="#p-browser-data"/></animateMotion></circle>
        <circle id="b-env-hw" class="ball" r="4.5" fill="var(--brand-orange)" filter="url(#glow)"><animateMotion dur="1s" repeatCount="indefinite" rotate="auto"><mpath href="#p-env-hw"/></animateMotion></circle>
        <circle id="b-env-rep" class="ball" r="4.5" fill="var(--brand-orange)" filter="url(#glow)"><animateMotion dur="1s" repeatCount="indefinite" rotate="auto"><mpath href="#p-env-rep"/></animateMotion></circle>
        <circle id="b-env-deid" class="ball" r="4.5" fill="var(--violet)" filter="url(#glow)"><animateMotion dur="1.05s" repeatCount="indefinite" rotate="auto"><mpath href="#p-env-deid"/></animateMotion></circle>
        <circle id="b-deid-out" class="ball" r="4.5" fill="var(--violet)" filter="url(#glow)"><animateMotion dur=".8s" repeatCount="indefinite" rotate="auto"><mpath href="#p-deid-out"/></animateMotion></circle>
        <circle id="b-out-up" class="ball" r="5" fill="var(--rose)" filter="url(#glow)"><animateMotion dur="1.5s" repeatCount="indefinite" rotate="auto"><mpath href="#p-out-up"/></animateMotion></circle>

        <!-- ───────── YOUR DEVICE ───────── -->
        <g id="n-user" class="fo-node" data-col="teal">
          <foreignObject x="40" y="44" width="120" height="76">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="32" height="32" viewBox="0 0 36 36" fill="none">
                <circle cx="18" cy="12" r="7" fill="rgba(45,212,167,.18)" stroke="rgba(45,212,167,.7)" stroke-width="1.4"/>
                <circle cx="18" cy="12" r="3.5" fill="rgba(45,212,167,.5)"/>
                <path d="M5 32c0-7 5.4-12 13-12s13 5 13 12" fill="rgba(45,212,167,.15)" stroke="rgba(45,212,167,.6)" stroke-width="1.4" stroke-linecap="round"/>
              </svg></div>
              <div class="nt">You</div><div class="ns">bring a dataset</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-browser" class="fo-node" data-col="teal">
          <foreignObject x="292" y="40" width="180" height="86">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="34" height="34" viewBox="0 0 36 36" fill="none">
                <rect x="3" y="7" width="30" height="20" rx="3" fill="rgba(45,212,167,.12)" stroke="rgba(45,212,167,.65)" stroke-width="1.4"/>
                <rect x="13" y="13" width="10" height="8" rx="1.5" fill="rgba(45,212,167,.4)" stroke="rgba(45,212,167,.9)" stroke-width="1"/>
                <path d="M15 13v-2a3 3 0 0 1 6 0v2" stroke="rgba(45,212,167,.9)" stroke-width="1.2" fill="none" stroke-linecap="round"/>
                <circle cx="18" cy="16.8" r="1" fill="var(--teal)"/>
                <path d="M1 27h34l-3 5H4z" fill="rgba(45,212,167,.2)" stroke="rgba(45,212,167,.4)" stroke-width="1.1"/>
              </svg></div>
              <div class="nt">Your browser</div><div class="ns">the only place it is readable</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-assist" class="fo-node" data-col="sky">
          <foreignObject x="596" y="44" width="140" height="76">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="30" height="30" viewBox="0 0 30 30" fill="none">
                <rect x="4" y="7" width="22" height="17" rx="4" fill="rgba(56,189,248,.1)" stroke="rgba(56,189,248,.55)" stroke-width="1.3"/>
                <circle cx="11" cy="15" r="1.7" fill="var(--sky)"/>
                <circle cx="19" cy="15" r="1.7" fill="var(--sky)"/>
                <path d="M15 7V3" stroke="rgba(56,189,248,.7)" stroke-width="1.2" stroke-linecap="round"/>
                <circle cx="15" cy="2.6" r="1.4" fill="rgba(56,189,248,.75)"/>
              </svg></div>
              <div class="nt">Privacy assistant</div><div class="ns">sees 10 rows · optional</div>
            </div>
          </foreignObject>
        </g>

        <!-- encrypting indicator, shown on the "locked in your browser" step -->
        <g id="gearG" class="gear">
          <!-- Caption ABOVE the gear: below it, y~207 collides with the trust
               boundary label at y=202, which starts at x=56 and runs past x=230. -->
          <text class="gear-lbl" x="222" y="134" text-anchor="middle">encrypting</text>
          <g transform="translate(222,170)">
            <g class="gear-spin">
              <circle r="17" fill="rgba(45,212,167,.07)" stroke="rgba(45,212,167,.4)" stroke-width="1.1"/>
              <g fill="none" stroke="var(--teal)" stroke-width="2" stroke-linecap="round">
                <path d="M0,-17 V-23"/><path d="M0,17 V23"/>
                <path d="M-17,0 H-23"/><path d="M17,0 H23"/>
                <path d="M12,-12 L16.3,-16.3"/><path d="M-12,12 L-16.3,16.3"/>
                <path d="M12,12 L16.3,16.3"/><path d="M-12,-12 L-16.3,-16.3"/>
              </g>
              <circle r="6" fill="none" stroke="rgba(45,212,167,.85)" stroke-width="1.5"/>
            </g>
          </g>
        </g>

        <!-- ───────── INSIDE THE SEALED ZONE ───────── -->
        <g id="n-env" class="fo-node" data-col="violet">
          <foreignObject x="270" y="228" width="196" height="84">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc" style="border-radius:16px;padding:9px 10px 8px;">
              <div class="ico"><svg width="40" height="40" viewBox="0 0 38 38" fill="none">
                <rect x="3" y="3" width="32" height="32" rx="6" fill="rgba(157,140,255,.12)" stroke="rgba(157,140,255,.6)" stroke-width="1.5"/>
                <circle cx="19" cy="19" r="9" fill="rgba(157,140,255,.1)" stroke="rgba(157,140,255,.5)" stroke-width="1.2"/>
                <rect x="14" y="18" width="10" height="8" rx="1.6" fill="rgba(157,140,255,.35)" stroke="rgba(157,140,255,.8)" stroke-width="1"/>
                <path d="M16 18v-2.2a3 3 0 0 1 6 0V18" stroke="rgba(157,140,255,.85)" stroke-width="1.2" fill="none" stroke-linecap="round"/>
                <circle cx="19" cy="22" r="1.4" fill="var(--violet)"/>
              </svg></div>
              <div class="nt" style="font-size:12.5px;">Secure environment</div>
              <div class="ns" style="font-size:7.6px;">no one can see inside</div>
            </div>
          </foreignObject>
        </g>
        <circle id="envHub" cx="368" cy="322" r="3" fill="var(--violet)" opacity="0"/>

        <g id="n-hw" class="fo-node" data-col="amber">
          <foreignObject x="72" y="330" width="162" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="7" y="7" width="16" height="16" rx="2.5" fill="rgba(237,131,40,.12)" stroke="rgba(237,131,40,.6)" stroke-width="1.3"/>
                <rect x="11.5" y="11.5" width="7" height="7" rx="1" fill="rgba(237,131,40,.45)"/>
                <g stroke="rgba(237,131,40,.65)" stroke-width="1.2" stroke-linecap="round">
                  <path d="M11 7V3.5M15 7V3.5M19 7V3.5M11 23v3.5M15 23v3.5M19 23v3.5"/>
                  <path d="M7 11H3.5M7 15H3.5M7 19H3.5M23 11h3.5M23 15h3.5M23 19h3.5"/>
                </g>
              </svg></div>
              <div class="nt">Confidential hardware</div><div class="ns">Intel TDX · AMD SEV</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-report" class="fo-node" data-col="amber">
          <foreignObject x="526" y="330" width="162" height="72">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <path d="M7 3.5h11l5 5v18H7z" fill="rgba(237,131,40,.1)" stroke="rgba(237,131,40,.6)" stroke-width="1.3" stroke-linejoin="round"/>
                <path d="M18 3.5v5h5" fill="none" stroke="rgba(237,131,40,.6)" stroke-width="1.3" stroke-linejoin="round"/>
                <path d="M11 14h8M11 18h8M11 22h5" stroke="rgba(237,131,40,.7)" stroke-width="1.2" stroke-linecap="round"/>
                <circle cx="22.5" cy="21.5" r="4.5" fill="rgba(237,131,40,.9)"/>
                <path d="M20.6 21.6l1.4 1.4 2.4-2.6" stroke="var(--ink)" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
              </svg></div>
              <div class="nt">Attestation report</div><div class="ns">signed by the hardware</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-deid" class="fo-node" data-col="violet">
          <foreignObject x="200" y="454" width="165" height="78">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="2" y="2" width="26" height="26" rx="5" fill="rgba(157,140,255,.1)" stroke="rgba(157,140,255,.5)" stroke-width="1.2"/>
                <circle cx="10" cy="11" r="2.4" fill="rgba(157,140,255,.55)"/>
                <rect x="15" y="9" width="9" height="1.8" rx=".9" fill="rgba(157,140,255,.4)"/>
                <rect x="15" y="12.4" width="6" height="1.8" rx=".9" fill="rgba(157,140,255,.4)"/>
                <path d="M6 18h18M6 21.5h12" stroke="rgba(157,140,255,.5)" stroke-width="1.4" stroke-linecap="round"/>
                <path d="M7.5 10l5 3" stroke="var(--violet)" stroke-width="1.2" stroke-linecap="round"/>
              </svg></div>
              <div class="nt">De-identify</div><div class="ns">k-anon · DP · masking</div>
            </div>
          </foreignObject>
        </g>

        <g id="n-out" class="fo-node" data-col="rose">
          <foreignObject x="391" y="454" width="165" height="78">
            <div xmlns="http://www.w3.org/1999/xhtml" class="nc">
              <div class="ico"><svg width="28" height="28" viewBox="0 0 30 30" fill="none">
                <rect x="2" y="2" width="26" height="26" rx="5" fill="rgba(244,114,182,.1)" stroke="rgba(244,114,182,.5)" stroke-width="1.2"/>
                <rect x="8" y="14" width="14" height="10" rx="2.5" fill="rgba(244,114,182,.32)" stroke="rgba(244,114,182,.7)" stroke-width="1"/>
                <path d="M11 14v-3.5a4 4 0 0 1 8 0V14" stroke="rgba(244,114,182,.75)" stroke-width="1.3" fill="none" stroke-linecap="round"/>
                <circle cx="15" cy="19.5" r="1.7" fill="var(--rose)"/>
              </svg></div>
              <div class="nt">Re-encrypted</div><div class="ns">the same key, back to you</div>
            </div>
          </foreignObject>
        </g>

      </svg>

      <div class="legend">
        <span><i style="background:var(--teal)"></i>You &amp; your browser</span>
        <span><i style="background:var(--sky)"></i>Assistant (optional)</span>
        <span><i style="background:var(--violet)"></i>Secure environment</span>
        <span><i style="background:var(--brand-orange)"></i>Attestation</span>
        <span><i style="background:var(--rose)"></i>Your result</span>
        <span style="color:rgba(157,140,255,.6);">▢ Sealed zone</span>
      </div>
    </div>
  </div>

  <!-- ── RIGHT: SCROLLING STEPS ── -->
  <div class="steps-col">

    <section class="step" data-step="1"
      data-nodes="n-user n-browser" data-paths="p-user-browser" data-balls="b-user-browser">
      <p class="num">Step 01</p>
      <h2>You sign in and submit</h2>
      <p>You use the browser to log in and hand over your dataset. It is loaded into <strong>your browser</strong> — and for now that is the only place it is readable.</p>
    </section>

    <section class="step" data-step="2"
      data-nodes="n-browser n-assist" data-paths="p-browser-assist" data-balls="b-browser-assist">
      <p class="num">Step 02</p>
      <h2>Choosing how to anonymise</h2>
      <p>A sample of your data — <strong>the first 10 rows</strong> — goes to a privacy assistant, which suggests which technique suits each column. It never sees the rest of the file.</p>
      <p>This step is entirely optional: <strong>configure the options yourself</strong> and nothing is sampled at all.</p>
      <span class="chip">optional · first 10 rows</span>
    </section>

    <section class="step" data-step="3"
      data-nodes="n-browser n-env" data-paths="p-browser-env" data-balls="b-browser-env"
      data-shell="env" data-trust="1">
      <p class="num">Step 03</p>
      <h2>A secure channel opens</h2>
      <p>Your browser establishes a <strong>secure channel</strong> to our secure environment — the sealed space where the anonymisation will actually happen.</p>
    </section>

    <section class="step" data-step="4"
      data-nodes="n-env n-hw" data-paths="p-env-hw" data-balls="b-env-hw"
      data-shell="env" data-trust="1">
      <p class="num">Step 04</p>
      <h2>Sealed by the hardware itself</h2>
      <p>The environment runs on <strong>confidential computing hardware — Intel TDX or AMD SEV</strong>. Memory is encrypted by the processor, so the protection does not depend on us behaving well.</p>
      <p>Before you trust it with anything, you can <strong>ask it for a report</strong> attesting to its configuration.</p>
    </section>

    <section class="step" data-step="5"
      data-nodes="n-env n-report n-browser" data-paths="p-env-rep p-env-report" data-balls="b-env-rep b-env-report"
      data-shell="env" data-att-x="468" data-att-y="196" data-trust="1">
      <p class="num">Step 05</p>
      <h2>The environment proves what it is</h2>
      <p>The secure environment sends a <strong>report attesting its state</strong> back to your browser. The report is signed by the hardware, so nobody — including us — can alter what it says.</p>
      <span class="chip lock">signed by the hardware</span>
    </section>

    <section class="step" data-step="6"
      data-nodes="n-report" data-shell="env" data-trust="1">
      <p class="num">Step 06</p>
      <h2>What to look for in the report</h2>
      <p>The report is not meant to be taken on faith. These are the fields that carry the guarantee:</p>
      <div class="report-card">
        <div class="rc-head">
          <span>attestation report</span>
          <span class="rc-sig">✓ signature verified</span>
        </div>
        <dl>
          <div class="rc-row">
            <dt>x-ms-attestation-type</dt>
            <dd class="rc-val">sevsnpvm</dd>
            <dd class="rc-why">It really is confidential-computing hardware, not an ordinary server claiming to be one.</dd>
          </div>
          <div class="rc-row">
            <dt>x-ms-compliance-status</dt>
            <dd class="rc-val">azure-compliant-cvm</dd>
            <dd class="rc-why">The environment matches the confidential-computing baseline it is supposed to.</dd>
          </div>
          <div class="rc-row">
            <dt>x-ms-sevsnpvm-is-debuggable</dt>
            <dd class="rc-val">false</dd>
            <dd class="rc-why">Debugging is off. This is the one to check — with it on, the host could attach and read memory, and everything else in the report would be worthless.</dd>
          </div>
          <div class="rc-row">
            <dt>public key</dt>
            <dd class="rc-val">the key you encrypt to</dd>
            <dd class="rc-why">Carried inside the signed report, so the key is bound to the environment that proved itself — and your data can only be opened there.</dd>
          </div>
        </dl>
      </div>
    </section>

    <section class="step" data-step="7"
      data-nodes="n-browser" data-gear="1">
      <p class="num">Step 07</p>
      <h2>Locked before it leaves you</h2>
      <p>Your browser encrypts the data using <strong>the key supplied in the report</strong>. From this moment it can only be opened inside that one environment.</p>
      <p>Not by us. Not by the cloud administrators. Not by anyone who intercepts it on the way.</p>
      <span class="chip lock">encrypted on your device</span>
    </section>

    <section class="step" data-step="8"
      data-nodes="n-browser n-env" data-paths="p-browser-data" data-balls="b-browser-data"
      data-shell="env" data-trust="1">
      <p class="num">Step 08</p>
      <h2>The locked data is sent</h2>
      <p>Only ciphertext crosses the gap. What travels is <strong>useless to everyone</strong> except the environment that holds the matching key inside sealed memory.</p>
    </section>

    <section class="step" data-step="9"
      data-nodes="n-env n-deid n-out" data-paths="p-env-deid p-deid-out p-out-up"
      data-balls="b-env-deid b-deid-out b-out-up" data-shell="env" data-trust="1">
      <p class="num">Step 09</p>
      <h2>De-identified inside, and sent back</h2>
      <p>Within the sealed environment your data is decrypted and <strong>de-identified</strong> — k-anonymity, differential privacy, masking and redaction, whichever you chose.</p>
      <p>The result is re-encrypted <strong>with the same key</strong> and returned to your browser. The identifiable original never leaves the boundary.</p>
      <span class="chip">plaintext never leaves</span>
    </section>

    <section class="step" data-step="10"
      data-nodes="n-user n-browser" data-paths="p-user-browser" data-balls="b-user-browser">
      <p class="num">Step 10</p>
      <h2>That's it — it comes back to you</h2>
      <p>Your browser decrypts the result with the key it has held all along. You get your de-identified data back, and <strong>nobody except you has seen any part of it.</strong></p>
    </section>

  </div>
</main>

<!-- OUTRO -->
<section class="outro">
  <h2>Start to finish, your data stays <em>yours.</em></h2>
  <p class="sub">Encrypted in your browser before it leaves you, opened only inside an environment that proved what it was first, and returned locked with the same key — never readable by the people running the machines.</p>
  <div class="grid">
    <div class="card"><p class="k">You see it first</p><p>Your browser is where the data is readable. Only a 10-row sample ever goes anywhere else, and only if you let it.</p></div>
    <div class="card"><p class="k">It proves itself</p><p>The environment attests its configuration, signed by the hardware, before you send anything at all.</p></div>
    <div class="card"><p class="k">Sealed by hardware</p><p>Intel TDX and AMD SEV encrypt memory in the processor, putting operators and cloud administrators alike out of reach.</p></div>
    <div class="card"><p class="k">Back under your key</p><p>The de-identified result returns encrypted with the same key, and it is your browser that opens it.</p></div>
  </div>
  <p class="footer-note">anamika · confidential anonymisation</p>
</section>

`;
