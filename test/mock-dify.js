// Dify API の代わりに、試しの返事を少しずつ返す（手元の確認用）
const SAMPLE = `ご希望ありがとうございます！条件をもとに、しおりを作りました。

# 箱根 2泊3日 家族旅行のしおり

## 旅の概要
- **出発地**：東京
- **人数**：大人2人＋赤ちゃん（生後6ヶ月）
- **予算**：10万円

## 費用の目安
| 項目 | 金額 |
| --- | --- |
| 交通（ロマンスカー往復） | 約9,000円 |
| 宿泊（2泊・[[箱根湯本ホテル]]） | 約70,000円 |
| 食事 | 約15,000円 |
| **合計** | **約94,000円**（予算内） |

## スケジュール
### 1日目
| 時刻 | 予定 | メモ |
| --- | --- | --- |
| 10:00 | 新宿駅を出発 | 授乳をすませてから乗る |
| 11:30 | 箱根湯本駅に着く | 駅の授乳室を使える |
| 13:00 | [[箱根ガラスの森美術館]] | ベビーカーで回れる |
| 15:00 | 宿にチェックイン | 赤ちゃんはお昼寝 |

## ご当地グルメ
- **湯葉丼**：やさしい味の丼。[[箱根 暁庵]]（箱根湯本駅の近く）などで食べられます

## 持ち物リスト
### 赤ちゃん用
- [ ] おむつ（1日8枚 × 3日分）
- [ ] ミルク・哺乳びん
### 大人用
- [ ] 着替え

## 注意点・ワンポイント
予約の前に公式サイトで最新の情報を確認してください。

（これはモックの返事です。.env に DIFY_API_KEY を入れると本物の Dify につながります）`;

const encoder = new TextEncoder();
const sse = (obj) => encoder.encode(`data: ${JSON.stringify(obj)}\n\n`);

export function installMockDify() {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith("/parameters")) {
      return Response.json({
        opening_statement: "こんにちは！AI旅行プランナーです✈️ 出発地・人数・予算・日程を教えてください。（モック）",
        suggested_questions: [
          "東京発、家族3人、予算10万円、生後6ヶ月の赤ちゃんと2泊3日の旅行がしたい",
          "大阪発、1人旅、予算3万円で1泊2日のおすすめは？",
          "金沢2泊3日のご当地グルメを中心にしたプランを作って",
        ],
      });
    }
    if (url.includes("/chat-messages/") && url.endsWith("/stop")) {
      console.log("（モック）停止を受け付けました", url);
      return Response.json({ result: "success" });
    }
    if (url.endsWith("/chat-messages")) {
      const conversationId = JSON.parse(init.body).conversation_id || "mock-conversation";
      const chunks = SAMPLE.match(/[\s\S]{1,6}/g);
      const body = new ReadableStream({
        async pull(controller) {
          const piece = chunks.shift();
          if (piece === undefined) {
            controller.enqueue(sse({ event: "message_end", conversation_id: conversationId, task_id: "mock-task-0001" }));
            controller.close();
            return;
          }
          await new Promise((r) => setTimeout(r, 40));
          controller.enqueue(sse({ event: "message", answer: piece, conversation_id: conversationId, task_id: "mock-task-0001" }));
        },
      });
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    }
    return realFetch(input, init);
  };
}
