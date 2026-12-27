from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

SetCategory = Literal["booster", "starter", "extra", "yell", "promo"]
TranslationSource = Literal["auto", "manual", "llm"]
TranslationProvider = Literal["free", "gemini", "openai"]


class SetSummary(BaseModel):
    slug: str
    code: str
    title_jp: str
    title_zh: str = ""
    category: SetCategory = "booster"
    cover_image: str = ""
    card_count: int = 0
    unique_card_count: int = 0
    synced_at: Optional[str] = None
    price_updated_at: Optional[str] = None
    synced: bool = False


class CardVariant(BaseModel):
    item_id: str
    set_slug: str
    card_id: str
    name_jp: str = ""
    rarity: str = ""
    variant_label: str = ""
    price_jpy: int = 0
    stock_text: str = ""
    in_stock: bool = False
    thumb_url: str = ""
    image_url: str = ""
    yuyutei_url: str = ""
    updated_at: Optional[str] = None


class SetData(BaseModel):
    slug: str
    code: str = ""
    title_jp: str = ""
    title_zh: str = ""
    category: SetCategory = "booster"
    cover_image: str = ""
    variants: list[CardVariant] = Field(default_factory=list)
    synced_at: Optional[str] = None
    price_updated_at: Optional[str] = None


class CardSpec(BaseModel):
    card_id: str
    name_jp: str = ""
    card_type: str = ""  # 推しホロメン | ホロメン | サポート | エール
    color: str = ""
    bloom_stage: str = ""
    hp: Optional[int] = None
    life: Optional[int] = None
    effect_jp: str = ""
    arts_jp: str = ""
    oshi_skill_jp: str = ""
    oshi_sp_skill_jp: str = ""
    support_type: str = ""
    text_jp: str = ""
    tags: list[str] = Field(default_factory=list)
    baton_pass: str = ""
    extra_jp: str = ""
    unlimited_copies: bool = False
    source_url: str = ""
    updated_at: Optional[str] = None


class CardTranslation(BaseModel):
    card_id: str
    name_zh: str = ""
    effect_zh: str = ""
    arts_zh: str = ""
    oshi_skill_zh: str = ""
    oshi_sp_skill_zh: str = ""
    text_zh: str = ""
    extra_zh: str = ""
    tags_zh: list[str] = Field(default_factory=list)
    source: TranslationSource = "auto"
    updated_at: Optional[str] = None


class CardRecord(BaseModel):
    card_id: str
    set_slug: str
    name_jp: str = ""
    card_type: str = ""
    color: str = ""
    bloom_stage: str = ""
    hp: Optional[int] = None
    life: Optional[int] = None
    effect_jp: str = ""
    arts_jp: str = ""
    oshi_skill_jp: str = ""
    oshi_sp_skill_jp: str = ""
    support_type: str = ""
    text_jp: str = ""
    tags: list[str] = Field(default_factory=list)
    baton_pass: str = ""
    extra_jp: str = ""
    unlimited_copies: bool = False
    translation: Optional[CardTranslation] = None
    variants: list[CardVariant] = Field(default_factory=list)
    all_variants: list[CardVariant] = Field(default_factory=list)
    min_price_jpy: int = 0
    max_price_jpy: int = 0
    rarities: list[str] = Field(default_factory=list)
    primary_image_url: str = ""
    primary_thumb_url: str = ""
    in_stock: bool = False


class Deck(BaseModel):
    id: str
    name: str
    oshi_card_id: Optional[str] = None
    main_cards: dict[str, int] = Field(default_factory=dict)
    yell_cards: dict[str, int] = Field(default_factory=dict)
    preferred_variants: dict[str, str] = Field(default_factory=dict)
    notes: str = ""
    created_at: str = ""
    updated_at: str = ""


class DeckValidation(BaseModel):
    deck_id: str
    valid: bool
    oshi_count: int
    main_count: int
    yell_count: int
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    total_price_jpy: int = 0
    color_distribution: dict[str, int] = Field(default_factory=dict)
    bloom_distribution: dict[str, int] = Field(default_factory=dict)
    type_distribution: dict[str, int] = Field(default_factory=dict)


class AppSettings(BaseModel):
    translation_provider: TranslationProvider = "free"
    gemini_api_key: str = ""
    openai_api_key: str = ""
    currency_enabled: bool = False
    currency_code: str = "TWD"
    currency_rate: float = 0.21
    auto_sync_drive: bool = False


class SyncTaskStatus(BaseModel):
    task_id: str
    kind: str
    status: Literal["pending", "running", "completed", "failed"] = "pending"
    phase: str = ""
    current: int = 0
    total: int = 0
    message: str = ""
    logs: list[str] = Field(default_factory=list)
    started_at: str = ""
    finished_at: Optional[str] = None
    error: Optional[str] = None
    result: dict = Field(default_factory=dict)
