# SeedPlay 기여 안내

관심 가져 주셔서 고맙습니다. SeedPlay는 작은 프로젝트이고 시간을 쪼개 관리하므로, 범위가 분명하고
작은 기여일수록 빨리 merge됩니다. [English](CONTRIBUTING.md)

## 도울 수 있는 일

- **내 게임에 붙여 보고** 막히거나 헷갈린 점을 알려 주세요. 코드가 없어도 어댑터 구조를 공유하는
  issue는 큰 도움이 됩니다.
- [docs/good-first-issues.md](docs/good-first-issues.md)에서 **입문 과제**를 고르세요. 페르소나, 지표,
  리포트 개선, CLI 편의 기능, doctor 힌트, 작은 예제 게임이 있습니다.
- **문서와 번역**(README, 프로토콜, 한국어·영어 내용 맞추기).
- 실패하는 테스트를 함께 넣은 **버그 수정**.

입문 과제보다 큰 작업(프로토콜 필드, 새 CLI 명령, MCP 도구, 의존성 추가)은 코드를 쓰기 전에 issue를
먼저 열어 방향을 맞춰 주세요.

## 개발 환경

```sh
git clone https://github.com/digdagdac/seedplay && cd seedplay
npm ci       # 개발 의존성만 설치: 공식 MCP SDK 클라이언트(적합성 테스트), TypeScript(타입 검사)
npm test     # node:test, 약 15초
node bin/seedplay.js doctor --project examples/toy-market
```

Node 22 이상이 필요합니다. 런타임 코드는 **의존성이 없고**, 앞으로도 그렇게 유지합니다(테스트용
개발 의존성은 이유가 있으면 괜찮습니다).

## 코드 규칙

- JSDoc을 단 ESM JavaScript를 씁니다. 공개 API를 바꾸면 `types/*.d.ts`도 고쳐야 합니다
  (`test/types.test.js`가 런타임 export와 선언을 대조합니다).
- **모든 수정과 기능에는 `test/` 아래 테스트가 따라야 합니다.** 실제 게임 대신 `test/helpers.js`의
  `counterProject`, `makeProject`를 쓰세요.
- 결정성과 안전성은 기능입니다. 지표나 러너에 `Math.random`, `Date`를 넣지 않고,
  `<project>/.seedplay/` 밖에 쓰지 않으며, MCP로 config, 경로, 명령을 바꿀 수 있게 하지 않습니다.
- MCP 도구 결과 텍스트는 JSON 이스케이프 기준 18,000바이트 예산(JSON-RPC 래퍼 포함 20,000바이트
  이하) 안에 있어야 합니다(테스트가 있습니다).
- HTML 리포트는 외부 요청 없이 단독으로 열려야 합니다.
- PR을 열기 전에 로컬에서 `npm test`를 돌려 주세요. CI는 Linux, macOS, Windows × Node 22·24에서 돕니다.

## Pull request

- PR 하나에 주제 하나. *무엇을*만이 아니라 *왜*를 적고 관련 issue를 연결해 주세요.
- PR 템플릿(테스트, 문서, 호환성 변경)을 채워 주세요.
- **커밋에 sign-off를 해 주세요**(`git commit -s`). [Developer Certificate of Origin](https://developercertificate.org/)에
  동의한다는 뜻입니다. CLA는 없습니다.
- 첫 응답은 72시간 안에 드리는 것을 목표로 합니다.

## AI 도구 사용

AI 도구를 써도 됩니다. 다만 변경의 책임은 기여자에게 있습니다. 이해하고 직접 실행해 본 코드만 올리고,
PR 설명에 AI의 도움을 받은 부분을 적어 주세요. 검토되지 않은 대량 생성 PR은 닫습니다.

## 보안 문제

취약점은 공개 issue로 올리지 마세요. [SECURITY.md](SECURITY.md)를 보세요.

## 행동 강령

이 프로젝트는 [행동 강령](CODE_OF_CONDUCT.md)을 따릅니다.
