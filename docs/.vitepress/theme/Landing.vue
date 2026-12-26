<script setup lang="ts">
import { useData } from 'vitepress'

const { frontmatter: copy, isDark } = useData()
const releases = 'https://github.com/zning1994/mosu/releases'
const version = 'v0.2.1'
const platforms = [
  ['macOS', 'mac'],
  ['Windows', 'windows'],
  ['Linux', 'linux'],
]
const shot = (name: string) => `/shots/${copy.value.shots}/${name}.png`
</script>

<template>
  <main class="mosu">
    <section class="coast">
      <svg aria-hidden="true" class="shore" viewBox="0 0 1440 540" fill="none">
        <circle cx="1188" cy="146" r="63" fill="var(--sun)" />
        <g
          transform="translate(-48 0)"
          stroke="var(--ink)"
          stroke-linecap="round"
          stroke-width="2"
        >
          <path
            d="M227 91q9 -2 17 5q6 -10 18 -11M193 113q7 -2 13 4q5 -8 15 -9M284 70q5 -2 10 3q4 -6 11 -7"
          />
        </g>
        <path
          fill="var(--mist)"
          d="M0 98 Q38 100 93 139 T177 168 Q207 161 228 177 C362 262 422 254 580 278 L812 272 Q938 239 1010 216 C1125 174 1144 185 1230 146 Q1260 126 1282 130 L1440 61 V540 H0Z"
        />
        <path
          fill="var(--ridge)"
          d="M0 146 Q35 144 135 192 T307 236 L601 302 H794 L1015 241 Q1042 228 1103 222 T1242 193 Q1300 178 1323 146 L1440 115 V540 H0Z"
        />
        <path fill="var(--sea)" d="M0 238 H1440 V540 H0Z" />
        <path
          fill="var(--cape)"
          d="M0 175 L42 179 80 193 120 199 146 211 195 226 216 244 269 250 294 263 H0Z M1440 185 L1397 194 1386 210 1344 214 1326 227 1280 231 1260 246 1185 258 1142 270 H1440Z"
        />
        <g transform="translate(1344 140)" fill="var(--ink)">
          <path d="M-14 73 -8 21 H8 L14 73Z" fill="var(--paper)" />
          <path d="M-10 37H10L11 48H-11Z" fill="var(--sun)" />
          <path d="M-12 11 0 1 12 11Z M-12 20H12V24H-12Z M-2 55H2V62H-2Z M-1 29H1V34H-1Z" />
          <path
            d="M-7 11H7V20H-7Z M0 0V-7"
            stroke="var(--ink)"
            stroke-width="2"
            fill="var(--sun)"
          />
        </g>
        <g stroke="var(--ridge)" stroke-width="2" stroke-linecap="round">
          <path
            d="M0 282H58M65 282h61M83 296h114M12 326h79M130 327h34M62 348h43M1245 291h66M1320 291h105M1290 301h61M1314 329h102M1372 353h68M1262 369h23M48 395h119M6 402h29"
          />
        </g>
      </svg>
      <div class="lead">
        <p class="kicker">{{ copy.kicker }}</p>
        <h1>{{ copy.headline }}</h1>
        <p class="intro">{{ copy.intro }}</p>
        <div class="actions">
          <a class="get" :href="releases + '/latest'">
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M10 2v11m-5-5 5 5 5-5M3 14v3h14v-3" />
            </svg>
            {{ copy.download }}
          </a>
          <a :href="releases + '/tag/' + version">{{ version }} {{ copy.release }}</a>
        </div>
        <a class="systems" href="#install">macOS · Windows · Linux</a>
      </div>
    </section>

    <fieldset class="gallery">
      <legend class="sr-only">{{ copy.gallery }}</legend>
      <template
        v-for="(name, index) in [isDark ? 'hero-dark' : 'hero-light', 'find', 'blocks-light']"
        :key="index"
      >
        <input
          class="sr-only"
          type="radio"
          name="view"
          :id="'view-' + index"
          :checked="index === 0"
        />
        <label :for="'view-' + index">{{ copy.views[index] }}</label>
        <a
          class="preview"
          :href="shot(name)"
          target="_blank"
          rel="noopener"
          :title="copy.zoom"
          :aria-label="copy.zoom + ' · ' + copy.captions[index]"
        >
          <img
            :src="shot(name)"
            :alt="copy.captions[index]"
            :loading="index === 0 ? 'eager' : 'lazy'"
          />
        </a>
      </template>
    </fieldset>

    <div class="guide">
      <section>
        <h2>{{ copy.local }}</h2>
        <p>{{ copy.copy }}</p>
        <svg class="files" viewBox="0 0 384 142" fill="none" aria-hidden="true">
          <g
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
            stroke-linecap="round"
          >
            <path d="M6 39V23h39l11 11h58v89H6Z" fill="var(--mist)" />
            <path d="M21 75V12h56l18 18v52" fill="var(--paper)" />
            <path d="M77 12v18h18M34 29h28M34 40h44" />
            <path d="M6 123 16 54H128L116 123Z" fill="var(--sea)" />
            <path
              d="M146 86h20q18 0 18-18V51q0-18 18-18h53m-88 53q17 0 17 12t18 12h53M248 26l7 7-7 7m0 63 7 7-7 7"
            />
            <path
              d="M278 8h76l17 17v34h-93zM354 8v17h17M278 84h76l17 17v34h-93zM354 84v17h17"
              fill="var(--paper)"
            />
          </g>
          <g
            text-anchor="middle"
            fill="currentColor"
            font-family="monospace"
            font-weight="600"
            font-size="18"
          >
            <text x="66" y="94">.md</text>
            <text x="322" y="41">PDF</text>
            <text x="322" y="117">HTML</text>
          </g>
        </svg>
      </section>
      <section id="install">
        <h2>{{ copy.install }}</h2>
        <details v-for="[label, key] in platforms" :key="key">
          <summary>{{ label }}</summary>
          <p>
            {{ copy[key] }} <a :href="releases + '/latest'">{{ copy.download }}</a>
          </p>
        </details>
        <details>
          <summary>{{ copy.how }}</summary>
          <p>
            {{ copy.update }} <a href="/design/09-distribution#updates">{{ copy.policy }}</a>
          </p>
        </details>
      </section>
    </div>

    <div class="resources">
      <a href="/design/00-overview">{{ copy.docs }}</a>
      <a href="/plans/2026-12-26-mosu-product-roadmap">{{ copy.plan }}</a>
      <a href="https://github.com/zning1994/mosu">GitHub</a>
    </div>
  </main>
</template>
