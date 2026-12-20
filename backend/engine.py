"""Deterministic gross-pay operations. All amounts use decimal arithmetic."""

from calendar import monthrange, weekday
from decimal import Decimal, ROUND_HALF_UP
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

D = Decimal
CENT = D("0.01")
Money = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
Count = Annotated[int, Field(ge=0, le=1000000, strict=True)]
Month = Annotated[str, Field(pattern=r"^20\d\d-(0[1-9]|1[0-2])$")]
Label = Annotated[str, Field(min_length=1, max_length=100)]


class Schema(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Rule(Schema):
    base: dict[Label, Money] = Field(min_length=1)
    performance: Money
    quality: Money
    safety: Money
    night_rate: Money
    divisor: Decimal = Field(gt=0, le=31, decimal_places=2)
    minimum: Money
    holiday_by_base: list[Label]
    excluded: list[Label]
    # Inclusive lower bound, percentage. Ordered and exhaustive from zero.
    tiers: list[tuple[Count, Count]] = Field(min_length=1)
    meal_rates: tuple[Money, Money, Money]
    leave_calendar: Literal["weekdays"]
    probation: Literal["base_only"]

    @model_validator(mode="after")
    def valid(self):
        bounds = [n for n, _ in self.tiers]
        if bounds != sorted(set(bounds)) or bounds[0] != 0:
            raise ValueError("绩效档位须从零开始并逐级递增")
        if not set(self.holiday_by_base + self.excluded) <= self.base.keys():
            raise ValueError("岗位未定义")
        if any(v > 100 for _, v in self.tiers) or not all(self.base.values()):
            raise ValueError("检查绩效比例及岗位标准")
        return self


class Employee(Schema):
    code: Label
    name: Label
    job: Label
    days: list[Literal["日", "白", "休", "夜", "年"]] = Field(
        min_length=28, max_length=31
    )
    holiday: Count
    deduction: Money
    meals: tuple[Count, Count, Count]
    probation: bool
    sources: list[str] = Field(min_length=1)


class Inputs(Schema):
    month: Month
    rooms: Count
    employees: list[Employee] = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def valid(self):
        year, month = map(int, self.month.split("-"))
        if len({p.code for p in self.employees}) != len(self.employees):
            raise ValueError("员工编号重复")
        for p in self.employees:
            if len(p.days) != monthrange(year, month)[1] or p.holiday > len(p.days):
                raise ValueError("考勤天数与月份不符")
        return self


def money(value):
    return D(value).quantize(CENT, rounding=ROUND_HALF_UP)


def calculate(data: Inputs, rule: Rule):
    year, month = map(int, data.month.split("-"))
    rate = next(p for n, p in reversed(rule.tiers) if data.rooms >= n)
    people = sorted(data.employees, key=lambda p: p.code)
    rows = {}
    groups = {}
    for p in people:
        if p.job not in rule.base:
            raise ValueError("岗位缺少薪酬标准：" + p.job)
        nights = [i for i, v in enumerate(p.days, 1) if v == "夜"]
        leave = [
            i
            for i, v in enumerate(p.days, 1)
            if v == "年" and weekday(year, month, i) < 5
        ]
        if p.probation and (leave or p.deduction or p.holiday):
            raise ValueError("试用期特殊扣补须先核实")
        if p.deduction > rule.quality:
            raise ValueError("工作质量扣款超过标准")
        base = rule.base[p.job]
        holiday_base = base if p.job in rule.holiday_by_base else rule.minimum
        annual = sum(
            money(v * len(leave) / rule.divisor) for v in (rule.quality, rule.safety)
        )
        parts = dict(
            base=base,
            performance=money(rule.performance * rate / 100),
            quality=rule.quality - p.deduction,
            safety=rule.safety,
            night=rule.night_rate * len(nights),
            leave=-annual,
            share=D(0),
            holiday=(holiday_base * p.holiday / rule.divisor).quantize(
                D(1), rounding=ROUND_HALF_UP
            ),
        )
        if p.probation:
            parts = {k: v if k == "base" else D(0) for k, v in parts.items()}
        elif p.job not in rule.excluded:
            groups.setdefault(p.job, []).append(p.code)
        rows[p.code] = dict(
            code=p.code,
            name=p.name,
            job=p.job,
            parts=parts,
            evidence=dict(
                nights=nights,
                leave=leave,
                rooms=data.rooms,
                percent=rate,
                deduction=p.deduction,
                transfers={},
                sources=p.sources,
            ),
            meals=p.meals,
            meal_total=money(sum(n * r for n, r in zip(p.meals, rule.meal_rates))),
        )
    # Divide integer cents, assigning residual cents in employee ID order.
    for codes in groups.values():
        for code in codes:
            amount = -rows[code]["parts"]["leave"]
            if not amount:
                continue
            if len(codes) == 1:
                raise ValueError("年休扣款缺少同岗位分摊人员")
            regular = money(amount / (len(codes) - 1))
            for index, peer in enumerate(x for x in codes if x != code):
                share = regular if index < len(codes) - 2 else amount - regular * index
                rows[peer]["parts"]["share"] += share
                rows[peer]["evidence"]["transfers"][code] = share
    for row in rows.values():
        row["gross"] = money(sum(row["parts"].values()))
        if row["gross"] < 0:
            raise ValueError("应发金额为负，请核实")
    return dict(
        rows=list(rows.values()),
        total=money(sum(x["gross"] for x in rows.values())),
        count=len(rows),
        month=data.month,
        engine="gross-1",
    )


def audit(result):
    rows = result["rows"]
    if any(money(sum(r["parts"].values())) != r["gross"] for r in rows):
        raise ValueError("员工明细不平")
    if sum(r["gross"] for r in rows) != result["total"]:
        raise ValueError("应发汇总不平")
    if sum(r["parts"]["share"] for r in rows) != sum(
        sum(r["evidence"]["transfers"].values()) for r in rows
    ):
        raise ValueError("分摊记录不平")
    return {"balanced": True, "zero_pay": [r["code"] for r in rows if r["gross"] == 0]}


def validate_release(rule):
    """Exercise each grade and job before activating a rule. No batch is created."""
    employees = [
        Employee(
            code=str(i),
            name="校验",
            job=job,
            days=["夜"] + ["日"] * 27,
            holiday=1,
            deduction=0,
            meals=(1, 1, 1),
            probation=False,
            sources=["发布校验"],
        )
        for i, job in enumerate(rule.base)
    ]
    for rooms, _ in rule.tiers:
        audit(
            calculate(Inputs(month="2025-02", rooms=rooms, employees=employees), rule)
        )
