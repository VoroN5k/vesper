export interface Sticker {
    id:    string;
    name:  string;
    url:   string;
    order: number;
}

export interface StickerPack {
    id:           string;
    slug:         string;
    name:         string;
    description:  string | null;
    thumbnailUrl: string;
    isBuiltIn:    boolean;
    isPublic:     boolean;
    createdAt:    string;
    stickers:     Sticker[];
    isInstalled?: boolean;
}
