export interface AiAnalysisResult {
    meaningful: boolean;
    confidence: number;
    fallback: boolean;
    reason?: string;
}
