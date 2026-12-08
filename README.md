# React + TypeScript + Vite

## 환경변수

환경변수 파일은 백엔드와 같이 `.env/` 폴더에 둔다 (git 제외). 키 목록과 설명은 루트의 `.env.example`을 본다.

| 실행 | 읽는 파일 |
|---|---|
| `npm run dev` | `.env/.env.development` |
| `npm run build`, `npm run preview` | `.env/.env.prod` |
| `vite --mode dev` | `.env/.env.dev` |

예전 위치에서 옮기기:
- 루트의 `.env.local`, `.env.development.local` 등 → 내용을 `.env/.env.development`로 옮긴다. 루트에 두면 더 이상 읽지 않는다.
- 루트에 `.env` **파일**이 있으면 같은 이름의 폴더를 만들 수 없으므로, 내용을 `.env/.env.development`로 옮긴 뒤 파일을 지우고 폴더를 만든다.
- `.env/.env.local`은 만들지 않는다. Vite는 `.env.local`을 배포 빌드에서도 읽어 로컬 설정이 번들에 섞인다.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
