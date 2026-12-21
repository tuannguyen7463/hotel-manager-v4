// Quản lý tri thức của trợ lý đặt phòng
import { prisma } from "config/client";
import { DEFAULT_KNOWLEDGE, KNOWLEDGE_PAGES, splitList } from "services/assistant/knowledge";

export const MAX_ACTIVE = 100; // giới hạn phần dữ liệu gửi kèm mỗi lượt gọi AI
const LIMIT = { title: 120, answer: 1000, keywords: 1000, keyword: 60, keywordCount: 40 };
const ORDER = [{ sortOrder: "asc" as const }, { id: "asc" as const }];

export type KnowledgeInput = { title: string; keywords: string; answer: string; links: string; isActive: boolean };

export const listKnowledge = () => prisma.knowledgeEntry.findMany({ orderBy: ORDER });
export const getActiveKnowledge = () => prisma.knowledgeEntry.findMany({ where: { isActive: true }, orderBy: ORDER, take: MAX_ACTIVE });
export const getKnowledge = (id: number) => (Number.isInteger(id) && id > 0 ? prisma.knowledgeEntry.findUnique({ where: { id } }) : Promise.resolve(null));

/** Đọc biểu mẫu; không ném lỗi để trang hiển thị lại đúng nội dung vừa nhập */
export const readKnowledgeForm = (body: any): KnowledgeInput => {
    const str = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");
    const links = (Array.isArray(body?.links) ? body.links : [body?.links]).filter((h: unknown) => KNOWLEDGE_PAGES.some((p) => p.href === h));
    return { title: str(body?.title), keywords: splitList(str(body?.keywords)).join(", "), answer: str(body?.answer), links: [...new Set(links)].join(","), isActive: ["1", "on"].includes(body?.isActive) };
};

const validate = (d: KnowledgeInput) => {
    if (d.title.length < 2 || d.title.length > LIMIT.title) throw new Error(`Tên mục từ 2 đến ${LIMIT.title} ký tự.`);
    const kws = splitList(d.keywords);
    if (!kws.length) throw new Error("Nhập ít nhất một từ khóa.");
    if (kws.length > LIMIT.keywordCount || d.keywords.length > LIMIT.keywords) throw new Error(`Tối đa ${LIMIT.keywordCount} từ khóa.`);
    const bad = kws.find((k) => k.length < 2 || k.length > LIMIT.keyword || !/[\p{L}\p{N}]/u.test(k));
    if (bad) throw new Error(`Từ khóa "${bad.slice(0, 30)}" cần từ 2 đến ${LIMIT.keyword} ký tự.`);
    if (d.answer.length < 5 || d.answer.length > LIMIT.answer) throw new Error(`Câu trả lời từ 5 đến ${LIMIT.answer} ký tự.`);
};

const checkActiveLimit = async (exceptId?: number) => {
    const n = await prisma.knowledgeEntry.count({ where: { isActive: true, ...(exceptId && { id: { not: exceptId } }) } });
    if (n >= MAX_ACTIVE) throw new Error(`Chỉ bật được tối đa ${MAX_ACTIVE} mục. Hãy tắt bớt mục không dùng.`);
};
const mustFind = async (id: number) => { const e = await getKnowledge(id); if (!e) throw new Error("Không tìm thấy mục tri thức."); return e; };

export const createKnowledge = async (d: KnowledgeInput) => {
    validate(d);
    if (d.isActive) await checkActiveLimit();
    const last = await prisma.knowledgeEntry.aggregate({ _max: { sortOrder: true } });
    return prisma.knowledgeEntry.create({ data: { ...d, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
};
export const updateKnowledge = async (id: number, d: KnowledgeInput) => {
    await mustFind(id); validate(d);
    if (d.isActive) await checkActiveLimit(id);
    return prisma.knowledgeEntry.update({ where: { id }, data: d });
};
export const toggleKnowledge = async (id: number) => {
    const e = await mustFind(id);
    if (!e.isActive) await checkActiveLimit(id);
    return prisma.knowledgeEntry.update({ where: { id }, data: { isActive: !e.isActive } });
};
export const deleteKnowledge = async (id: number) => { await mustFind(id); return prisma.knowledgeEntry.delete({ where: { id } }); };

/** Thêm lại các mục mẫu đã bị xóa; không đụng tới mục đang có */
export const restoreDefaultKnowledge = async (): Promise<number> => {
    const have = new Set((await prisma.knowledgeEntry.findMany({ where: { systemKey: { not: null } }, select: { systemKey: true } })).map((e) => e.systemKey));
    const missing = DEFAULT_KNOWLEDGE.map((d, i) => ({ ...d, sortOrder: i + 1 })).filter((d) => !have.has(d.systemKey));
    if (missing.length) await prisma.knowledgeEntry.createMany({ data: missing, skipDuplicates: true });
    return missing.length;
};
