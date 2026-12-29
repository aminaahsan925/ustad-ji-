"""Request bodies. Unknown fields are rejected, so typing mistakes are not silently ignored."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class StartRun(Body):
    business_id: str = Field(min_length=1, max_length=40, examples=["restaurant"])
    suspect: Literal["weather", "competitor", "lost_customers", "discounts", "quiet_day"] = "weather"


class OfficeStep(Body):
    done: list[Literal["read_network", "test_shared_cause", "excuse_rain", "map_leaks", "choose_branch"]] = \
        Field(max_length=5, examples=[["read_network"]])


class Refuse(Body):
    text: str = Field(min_length=1, max_length=200, examples=["15% se zyada nahi, budget 40 hazar"])


class StartBazaar(Body):
    shops: list[str] = Field(min_length=2, max_length=5, examples=[["restaurant", "salon", "clothing"]])
    budget: int = Field(ge=1_000, le=100_000_000, examples=[50_000])


class ApproveShop(Body):
    shop: str = Field(min_length=1, max_length=40, examples=["salon"])
    fingerprint: str = Field(min_length=16, max_length=16)


class Approve(Body):
    plan_version: int = Field(ge=1, examples=[3])


class OwnOffer(Body):
    discount_pct: int = Field(ge=1, le=90, examples=[15])
    min_bill: int = Field(ge=100, le=10_000_000, examples=[1200])
    gift: bool = False


class Ask(Body):
    question: str = Field(min_length=2, max_length=200, examples=["What does my competitor charge?"])


class Advice(Body):
    scope: Literal["business", "company"]
    id: str = Field(min_length=1, max_length=40, examples=["restaurant"])
    question: str = Field(min_length=2, max_length=300, examples=["Agar 30% discount doon to?"])


class Redeem(Body):
    code: str = Field(min_length=1, max_length=20)
    bill: int = Field(ge=1, le=10_000_000, examples=[1500])


class NewBusiness(Body):
    name: str = Field(min_length=2, max_length=40)
    budget: int = Field(ge=1_000, le=100_000_000)
    max_discount_pct: int = Field(ge=5, le=50)
    min_margin_pct: int = Field(ge=0, le=80)
    cost_pct: int = Field(ge=1, le=90)
    gift_name: str = Field(min_length=2, max_length=40)
    gift_cost: int = Field(ge=0, le=100_000)
    csv: str = Field(min_length=10)


class Khata(Body):
    image: str = Field(min_length=20, max_length=4_100_000, description="A JPEG, PNG or WebP photo in base64")


class NewSales(Body):
    csv: str = Field(min_length=10)
