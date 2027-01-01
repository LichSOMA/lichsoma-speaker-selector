# LichSOMA's Speaker Selector

토큰 선택과 별개로 채팅 화자를 지정하고 대화 기록을 HTML로 저장합니다.

## 주요 기능

- 채팅 입력창에서 토큰을 바꾸지 않고 화자를 선택합니다.
- 액터마다 감정별 초상화를 등록하고, 화자를 다시 선택하면 마지막 감정을 불러옵니다.
- 나레이터 연출과 일반 채팅에 서로 다른 글꼴을 지정합니다.
- 대화와 판정 카드를 한 개의 HTML 파일로 저장합니다. 테스크바와 함께 사용하면 아카이브에서 저장한 로그를 열고 검색할 수 있습니다.

## 설치 조건

| 버전 | Foundry VTT | 필수 모듈 |
|---|---|---|
| 4.3.0 | 13, 14 | 없음 |

**선택 연동** · Taskbar 2.0.0 이상

## 설치

1. [GitHub 설치용 module.json](https://github.com/LichSOMA/lichsoma-speaker-selector/releases/latest/download/module.json)의 링크 주소를 복사해 Foundry 모듈 설치 화면의 **Manifest URL**에 붙여 넣고 설치하세요.
2. 수동 설치 시에는 [GitHub 배포 ZIP](https://github.com/LichSOMA/lichsoma-speaker-selector/releases/download/4.3.0/lichsoma-speaker-selector.zip)을 풀어 사용자 데이터 폴더에 `Data/modules/lichsoma-speaker-selector/module.json` 경로가 되도록 배치한 뒤 Foundry를 재시작하세요.
3. 월드의 **게임 설정 → 모듈 관리**에서 **LichSOMA's Speaker Selector** 항목을 활성화하세요.

## 시작하기

채팅 입력 영역의 화자 목록에서 소유한 액터를 선택하세요. GM은 설정 버튼에서 액터와 감정별 초상화를 등록할 수 있습니다.

> **전체 채팅을 삭제하기 전**에 백업 HTML이 실제로 저장됐는지 확인하세요. 다운로드를 취소했다면 삭제 확인창에서 **아니요**를 선택하세요. 내장 글꼴은 서체별 전체 파일이 포함되므로 로그 용량이 커질 수 있습니다.

## 관련 문서

[상세 사용법](docs/GUIDE.md) · [4.3.0 변경 이력](CHANGELOG.md)

## AI 제작 안내

> 이 모듈의 코드 작성, 디버깅 및 테스트에 생성형 AI 도구를 활용했습니다.
>
> GitHub에서 독립적으로 배포하는 비공식 모듈입니다. Foundry Gaming LLC의 공식 제품이 아닙니다.

## 라이선스

자체 제작 코드에는 [MIT 라이선스](LICENSE.md)가 적용됩니다. 외부 자료와 별도 자산의 출처 및 이용 조건은 [제삼자 라이선스 및 배포 고지](THIRD_PARTY_NOTICES.md)를 확인하세요.
