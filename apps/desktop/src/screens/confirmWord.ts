// 確認の最後に入力する言葉の比べ方（ConfirmDialog の typeWord）

/** 入力の比べ方：全角・半角、大文字・小文字、空白の違い、ひらがな・カタカナの違いは、同じとみなす */
export function sameWord(typed: string, word: string): boolean {
  const flat = (text: string) =>
    text.normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  return flat(word).length > 0 && flat(typed) === flat(word);
}
