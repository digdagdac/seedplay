# SeedPlay

**턴 기반 시뮬레이션 게임의 실제 규칙 코드를 고정 seed로 수천 번 돌려 밸런스 리포트를 만듭니다. AI 에이전트가 MCP로 같은 실험을 하게 할 수도 있습니다.**

[English README](README.md) · [설계](docs/design.md) · [프로토콜](docs/protocol.md) ·
[샘플 리포트](https://htmlpreview.github.io/?https://github.com/digdagdac/seedplay/blob/main/docs/demo/toy-market-report.html)
([HTML](docs/demo/toy-market-report.html)) ·
[기여 안내](CONTRIBUTING.ko.md)

![토이 게임 밸런스 리포트: 정책별 핵심 수치와 진행 곡선](docs/demo/toy-market-report.png)

> **상태:** v0.1 초기 단계입니다. Node 22 이상, 런타임 의존성 없음, MIT 라이선스입니다. npm 패키지
> 이름은 [`seedplay`](https://www.npmjs.com/package/seedplay)입니다. CI는 Linux, macOS, Windows ×
> Node 22·24에서 돕니다.

## 왜 만들었나

육성, 경영, 타이쿤, 로그라이트 메타 루프 같은 게임은 수십 턴과 수백 번의 경로 의존적 선택으로 결과가
갈립니다. 스프레드시트나 별도 시뮬레이션 모델로 밸런스를 잡으면 실제로 배포하는 코드와 점점 어긋나는
사본을 조정하게 됩니다. SeedPlay는 **게임의 규칙 코드 그대로** 실행합니다.

- **모델이 아닌 실제 코드.** 기존 규칙 함수를 작은 어댑터로 감쌉니다(포함된 토이 게임과 VTuber
  사례 어댑터는 약 230~260줄입니다).
- **재현 가능.** 모든 판은 seed 하나로 결정되고, 수정 전후 비교도 같은 seed로 합니다.
- **기획자용 지표.** 진행 곡선, 엔딩 분포, 실패율, 선택 다양성, 지배 전략, 페이싱(결정 변화율, 정체
  턴)을 보여 줍니다. 지표는 "재미의 증거"가 아니라 **원인 후보**로 표시합니다.
- **에이전트 연동.** MCP 서버를 통해 Claude Code, Codex, Gemini CLI, Cursor, Grok Build가 sweep을
  돌리고 리포트를 읽고, 행동 수에 상한이 있는 단계별 결정으로 한 판을 직접 플레이할 수 있습니다.

## 60초 빠른 시작

Node 22 이상이 필요합니다. 아래에서 쓰는 토이 게임은 패키지에 들어 있습니다.

```sh
mkdir seedplay-demo
cd seedplay-demo
npm init -y
npm install seedplay
npx seedplay doctor --project node_modules/seedplay/examples/toy-market          # 결정성, 프로토콜, 행동 상한, 불변성 검사
npx seedplay run    --project node_modules/seedplay/examples/toy-market --seeds 1000
```

`run`은 요약을 출력하고 `node_modules/seedplay/examples/toy-market/.seedplay/results/<이름>.json`과 함께 `.seedplay/reports/`
아래에 단일 파일 HTML 리포트(inline SVG, 외부 요청 없음)와 Markdown 요약을 씁니다. 1,000 seed × 정책
4개가 노트북에서 1초 안팎에 끝납니다.

일부러 심은 익스플로잇을 찾는 실행과, 같은 seed로 수정 전후를 비교하는 실행입니다.

```sh
npx seedplay run --project node_modules/seedplay/examples/toy-market --seeds 1000 --param exploit=true --out rigged   # 특정 페르소나가 지배 전략으로 표시됨
npx seedplay run --project node_modules/seedplay/examples/toy-market --seeds 500 --out before
npx seedplay run --project node_modules/seedplay/examples/toy-market --seeds 500 --param dishFatigue=0.3 --out after
npx seedplay compare node_modules/seedplay/examples/toy-market/.seedplay/results/before.json node_modules/seedplay/examples/toy-market/.seedplay/results/after.json --project node_modules/seedplay/examples/toy-market
npx seedplay sweep --project node_modules/seedplay/examples/toy-market --grid "dishFatigue=0,0.1,0.2,0.3" --seeds 100
```

## 내 게임에 붙이기

1. 규칙 코드를 감싸는 **어댑터**를 씁니다(`describe / reset / decision / step / observe`). 한 턴을 행동
   64개 이하의 **단계(stage)**로 나누고 매크로 행동도 쓸 수 있어서, 봇과 LLM 에이전트가 플레이할 수
   있습니다. 상태는 불변이어야 하고 모든 난수는 seed에서 나와야 합니다.
   [docs/protocol.md](docs/protocol.md)와 [실제 적용 예](docs/adapter-vtuber-plan.md)를 참고하세요.
2. 프로젝트 루트에 **`seedplay.config.json`**을 둡니다.

   ```json
   {
     "adapter": "tools/seedplay-adapter.cjs",
     "policies": { "careful": { "type": "scripted", "module": "tools/careful.cjs", "params": { "restBelow": 45 } } },
     "defaults": { "policies": ["random", "greedy", "careful"], "seeds": 1000 }
   }
   ```

3. 게임 폴더에서 `npm install --save-dev seedplay`로 설치하고 `npx seedplay doctor --project .`를 먼저
   돌린 다음 `run`, `sweep`, `compare`를 씁니다. 어댑터는 ESM, CommonJS, UMD 모두 됩니다. 기본 정책은 `random`,
   `greedy`(한 턴 앞을 보는 탐색, `maxBranch` 기본값 16·최대 64까지 설정 가능), `greedy:macro`입니다.
   scripted 페르소나는 `choose(ctx)`를 export하는 일반 JS 모듈입니다.

| CLI | 하는 일 |
|---|---|
| `doctor` | 결정성(같은 seed를 새 worker 두 곳에서 반대 순서로 실행), 프로토콜, 행동 상한, 상태 불변성, 종료 검사 |
| `run` | seed × 정책 실행 → 결과 JSON, HTML·Markdown 리포트 |
| `sweep` | 같은 seed로 파라미터 격자(`--grid k=a,b,c`)나 seed 기반 표본(`--range k=min:max --samples N`) 실행 |
| `compare` | 저장된 결과 두 개의 정책별 차이. seed나 정책이 다르면 경고 |
| `describe`, `report`, `mcp` | 게임 명세 출력, 리포트 다시 만들기, MCP 서버 시작 |

## AI 에이전트 (MCP)

`npx -y seedplay mcp --project <dir>`는 MCP stdio 서버(MCP 2025-06-18)입니다.
도구는 `describe_game`, `run_batch`, `sweep`, `compare_results`, `get_report`, `play_start`,
`play_step`, `play_end`입니다. 도구 결과 텍스트는 JSON-RPC 래퍼 여유를 두고 JSON 이스케이프 기준
18,000바이트 예산으로 잘라 20,000바이트 아래로 유지하며, `play_step`은 행동을 20개씩 페이지로 나눠
매크로부터 보여 줍니다.

`npx -y`는 게임 폴더에 설치된 버전을 쓰고, 없으면 처음 실행할 때 내려받습니다. 클라이언트는 게임 폴더에서
시작하고, 다른 위치에서 서버를 띄운다면 `.` 대신 프로젝트 절대경로를 씁니다. Windows에서 클라이언트가
`npx`를 실행하지 못하면 명령을 `cmd`로 바꾸고 인자 앞에 `"/c", "npx"`를 넣습니다.

**Claude Code** — 프로젝트의 `.mcp.json`(Grok Build도 읽습니다) 또는
`claude mcp add seedplay -- npx -y seedplay mcp --project .`

```json
{ "mcpServers": { "seedplay": { "command": "npx", "args": ["-y", "seedplay", "mcp", "--project", "."] } } }
```

**Codex CLI** — `~/.codex/config.toml`

```toml
[mcp_servers.seedplay]
command = "npx"
args = ["-y", "seedplay", "mcp", "--project", "."]
```

**Gemini CLI** — `.gemini/settings.json`

```json
{ "mcpServers": { "seedplay": { "command": "npx", "args": ["-y", "seedplay", "mcp", "--project", "."] } } }
```

**Cursor** — `.cursor/mcp.json`

```json
{ "mcpServers": { "seedplay": { "command": "npx", "args": ["-y", "seedplay", "mcp", "--project", "${workspaceFolder}"] } } }
```

**Grok Build** — `.grok/config.toml`(프로젝트 범위, 폴더를 신뢰한 뒤에 적용됩니다)

```toml
[mcp_servers.seedplay]
command = "npx"
args = ["-y", "seedplay", "mcp", "--project", "."]
startup_timeout_sec = 120
```

이런 식으로 요청할 수 있습니다. *"`dishFatigue`로 작은 sweep을 돌려 후반이 정체되는 구간을 찾고, 기본
행동으로 한 판 플레이한 뒤 상수 수정안을 내고, 같은 seed로 `compare_results`를 돌려 확인해 줘."*
게임 상수는 에이전트가 자기 편집 도구로 사용자 승인을 받아 고칩니다. MCP로는 config, 경로, 명령을 바꿀
수 없습니다.

## 사례: "작은 방송국" (40분기 VTuber 경영 게임)

[digdagdac/vtuber-management-prototype](https://github.com/digdagdac/vtuber-management-prototype)은
vanilla JS로 만든 경영 게임입니다(40분기, 일정, 스태프, 프로젝트, 이벤트, 엔딩 20종). 기획 문서에
"40분기 반복감"이라는 질문이 있습니다. 게임 저장소에 SeedPlay 어댑터(`tools/seedplay-adapter.cjs`)가
들어 있고, 한 분기를 6~9개 단계로 나누어 어떤 결정도 행동이 41개를 넘지 않습니다. 1,000 seed × 정책
3개(`careful` = 게임 자체 테스트 봇, `trend`, `random`)가 8 worker에서 약 60초에 끝나고, `doctor`는 trace
불일치 0건으로 통과합니다.

![VTuber 게임 수정 전후 비교 리포트](docs/demo/vtuber-compare-1000.png)

**수정 전** 실행에서 보인 것([사례 전체](demo/vtuber/README.md)):

- **후반 정체**: 모든 봇에서 전반 대비 후반 정체 분기(`fans` 상대 성장률 `< 2%`, 2% 미만의 소폭 증가
  포함) 비율이 오릅니다(`careful` 1.2% → 21.6%, `trend` 7.0% → 23.3%). 티어를 올리지 않는 플레이어는
  티어 상한에 성장이 막힙니다.
- **31분기 급등**: 31분기에 도달한 판 중 `careful`의 97.6%(n=1,000)와 `trend`의 87.8%(n=999)가
  31분기 정체로 기록됩니다(30분기는 각각 18.3%, 10.8%). 30분기 스토리 이벤트와 30→31분기 전환을
  확인할 대상입니다.
- **엔딩 쏠림**: scripted 봇 둘 다 seed의 99.7% 이상에서 같은 특수 엔딩에 도달하고, 엔딩 20종 중 10종은
  어떤 정책도 도달하지 못합니다.

**수정 후**에는 두 파라미터 후보 변경(`tierCeilingScale=1.5`, `tierNeedScale=0.7`)을 시험했습니다
([비교 리포트](https://htmlpreview.github.io/?https://github.com/digdagdac/seedplay/blob/main/docs/demo/vtuber-compare-1000.html),
[HTML](docs/demo/vtuber-compare-1000.html), [Markdown](docs/demo/vtuber-compare-1000.md)). 티어를 올리는 `trend`는 후반 정체가 줄었지만(23.3% →
18.5%) `careful`은 오히려 **늘었고**(21.6% → 27.1%), 엔딩 쏠림과 31분기 급등(`careful` 97.6%, `trend`
84.4%)은 거의 변하지 않았습니다. 이 상수 변경만으로는 모든 페르소나의 후반 반복감이 풀리지 않았으므로,
스토리·엔딩 구조 점검과 추가 파라미터 가설 실험이 더 유력한 다음 단계입니다. SeedPlay는 *어디를 볼지*
좁혀 주고, 판단은 기획자의 직접 플레이가 합니다.

## 한계

- **턴 기반의 결정적 규칙만 다룹니다.** 실시간 액션 게임이나 엔진 프레임 루프에 얽힌 규칙은 대상이
  아닙니다. 규칙을 seed 기반 난수를 쓰는 순수 함수로 호출할 수 있어야 합니다(아니면 `doctor`가
  알려 줍니다).
- **v0.1은 JavaScript 어댑터만 지원합니다.** C#/.NET(Unity 프로젝트의 순수 로직)과 언어 중립 stdio
  호스트는 v0.2 계획입니다.
- **봇은 사람이 아닙니다.** `greedy`는 한 턴 앞만 보고 느릴 수 있습니다(VTuber 게임에서 판당 약 15초).
  페르소나의 품질은 작성한 만큼입니다. 지표는 원인 후보를 짚을 뿐 재미를 판정하지 않습니다.
- **API는 초기(`0.x`) 단계**이고, 개인이 시간을 쪼개 관리하는 작은 프로젝트입니다.

## 신뢰 경계

SeedPlay는 **프로젝트의 코드를 실행합니다**(어댑터, scripted 정책, 게임 규칙). 권한은 `npm test`를
실행할 때와 같습니다. 신뢰할 수 없는 저장소나 fork PR에는 돌리지 마세요. `worker_threads`는 병렬
실행과 멈춘 코드의 강제 종료용이며 **샌드박스가 아닙니다.** config 경로는 realpath 기준으로
`--project` 안에 있어야 하고, 파일은 `<project>/.seedplay/` 아래에만 쓰며, 코어는 네트워크를 쓰지
않습니다. 자세한 내용은 [docs/design.md §7](docs/design.md#7-trust-boundary-and-security)과
[SECURITY.md](SECURITY.md)에 있습니다.

## 선행 사례

| | 실제 코드 실행 | 장기 루프용 기획 지표 | MCP 에이전트 플레이 |
|---|---|---|---|
| Machinations | 아니오(별도 다이어그램 모델) | 자원 흐름 | 아니오 |
| [Kalivra](https://github.com/DevBawky/Kalivra) | 아니오(데이터·수식 모델, 전투 중심) | 전투 밸런스 | 아니오 |
| SimPy / Mesa | 아니오(Python으로 다시 모델링) | 범용 시뮬레이션 | 아니오 |
| ML-Agents / Gymnasium / OpenSpiel | 예(RL 환경) | 아니오(에이전트 학습용) | 아니오 |
| Unity Editor MCP 서버, playcaller | 예(실행 중인 에디터·UI) | 아니오 | UI 수준 |
| **SeedPlay** | **예(규칙 함수를 감싼 어댑터)** | **예** | **예, 상한 있는 단계** |

자세한 비교는 [docs/design.md §8](docs/design.md#8-prior-art)에 있습니다.

## 로드맵

- **v0.2**: 언어 중립 stdio 어댑터 호스트, C#/.NET 어댑터 SDK, git ref 비교, CI 밸런스 diff Action,
  beam search 정책, Jupyter/pandas 예제.
- **`@seedplay/assets`**: 생성한 게임 아트의 일관성을 관리하는 선택 패키지(스타일 가이드, 참조 시트,
  프롬프트 패킷, 출처 기록, 커버리지·팔레트 검사).
- **v0.3**: Unity batchmode 어댑터(실험), Optuna 튜닝, Gymnasium 래퍼.

## 기여

버그 제보, 직접 만든 게임의 어댑터, 페르소나, 지표, 문서 기여를 환영합니다.
[CONTRIBUTING.ko.md](CONTRIBUTING.ko.md)와 [docs/good-first-issues.md](docs/good-first-issues.md)부터
보세요. [행동 강령](CODE_OF_CONDUCT.md)을 지켜 주세요.

```sh
git clone https://github.com/digdagdac/seedplay
cd seedplay
npm ci     # 개발 의존성만 설치(적합성 테스트용 공식 MCP SDK 클라이언트, 타입 검사용 TypeScript)
npm test
```

## 라이선스

MIT입니다. `examples/`의 토이 게임도 MIT입니다. VTuber 게임은 별도 저장소이고 코드는 MIT, 아트는 그
라이선스에 포함되지 않습니다.
