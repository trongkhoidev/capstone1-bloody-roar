export async function askMock(system: string, user: string) {
  const response = await fetch("http://127.0.0.1:4019/chat/completions", {
    method: "POST", body: JSON.stringify({ messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  if (!response.ok) throw new Error(await response.text());
  const body = await response.json() as { choices: Array<{ message: { content: string } }> };
  return body.choices[0]!.message.content;
}

export const flag = (name: string) => process.argv[process.argv.indexOf(name) + 1]!;
