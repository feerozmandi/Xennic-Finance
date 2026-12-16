import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { PrismaService } from '../../config/prisma.service.js'
import { AuditService } from '../audit/audit.service.js'
import type { AuthenticatedUser } from '../../common/guards/roles.guard.js'
import {
  validateJournalEntry,
  type JournalLineDraft,
} from '../../accounting/journal.js'
import { formatMinorUnitsAsDecimal, parseAmountMinorUnits } from '../../accounting/money.js'
import {
  minorUnitsToPrismaDecimal,
  prismaDecimalToMinorUnits,
} from '../../accounting/prisma-money.js'
import type { CreateJournalEntryDto, UpdateJournalEntryDto, VersionedActionDto } from './journal.dto.js'

const ENTRY_STATUS = { DRAFT: 'DRAFT', POSTED: 'POSTED', VOID: 'VOID' } as const
type EntryStatus = (typeof ENTRY_STATUS)[keyof typeof ENTRY_STATUS]

type JournalLineSide = 'DEBIT' | 'CREDIT'

const ENTRY_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Parses a calendar date (not an instant) and normalises it to UTC midnight.
 * The stored value is always midnight UTC, so reading it under any timezone
 * reproduces the same civil date; no local-time conversion happens anywhere.
 */
const parseEntryDate = (value: string): Date => {
  const match = ENTRY_DATE_PATTERN.exec(value.trim())
  if (!match) throw new BadRequestException('تاریخ سند باید با فرمت YYYY-MM-DD باشد')
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new BadRequestException('تاریخ سند نامعتبر است')
  }
  return date
}

/** Prisma reports a unique-constraint violation with this code. */
const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002'

export type JournalLineView = {
  id: string
  accountId: string
  side: JournalLineSide
  amountMinor: string
  amountTomans: string
  memo: string | null
  createdAt: string
}

export type JournalEntryView = {
  id: string
  organizationId: string
  status: EntryStatus
  entryDate: string
  description: string | null
  version: number
  idempotencyKey: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  lines: JournalLineView[]
}

export type JournalListResult = { items: JournalEntryView[]; total: number }

export type JournalActor = Pick<AuthenticatedUser, 'id' | 'organizationId' | 'role'>

const DEFAULT_PAGE_SIZE = 25
const MAX_PAGE_SIZE = 100

type CanonicalLine = {
  accountId: string
  side: JournalLineSide
  amountMinor: string
  memo: string | null
}

type StoredLine = {
  id: string
  accountId: string
  side: JournalLineSide
  amountMinor: { toFixed(): string; toString(): string }
  memo: string | null
  createdAt: Date
}

type StoredEntry = {
  id: string
  organizationId: string
  status: EntryStatus
  entryDate: Date
  description: string | null
  version: number
  idempotencyKey: string
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
  lines: StoredLine[]
}

@Injectable()
export class JournalService {
  private readonly logger = new Logger(JournalService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Creates a draft entry. A repeated idempotency key returns the existing entry. */
  async create(
    actor: JournalActor,
    dto: CreateJournalEntryDto,
  ): Promise<{ entry: JournalEntryView; replayed: boolean }> {
    const entryDate = parseEntryDate(dto.entryDate)
    if (dto.idempotencyKey.trim().length === 0) throw new BadRequestException('کلید یکتا الزامی است')

    const organization = await this.prisma.organization.findUnique({
      where: { id: actor.organizationId },
      select: { deletedAt: true },
    })
    if (organization?.deletedAt) {
      throw new ConflictException('این سازمان غیرفعال است و امکان ایجاد سند جدید ندارد')
    }

    const normalizedLines = this.normalizeLines(dto.lines)
    validateJournalEntry({
      organizationId: actor.organizationId,
      entryDate,
      description: dto.description ?? null,
      lines: normalizedLines,
    })
    const payloadFingerprint = this.canonicalPayload(
      entryDate,
      dto.description ?? null,
      this.canonicalLines(normalizedLines),
    )

    const existing = await this.prisma.journalEntry.findFirst({
      where: { organizationId: actor.organizationId, idempotencyKey: dto.idempotencyKey },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    })
    if (existing) {
      if (this.storedPayloadFingerprint(existing) === payloadFingerprint) {
        return { entry: this.toView(existing), replayed: true }
      }
      throw new ConflictException('این کلید یکتا پیش‌تر با محتوای متفاوتی ثبت شده است')
    }

    const entryId = randomUUID()
    let created: StoredEntry
    try {
      created = await this.createEntryTransaction(entryId, actor, normalizedLines, entryDate, dto)
    } catch (error) {
      // A concurrent request with the same key may have won the unique-constraint
      // race; in that case the committed document is the idempotent replay.
      if (!isUniqueViolation(error)) throw error
      const raced = await this.prisma.journalEntry.findFirst({
        where: { organizationId: actor.organizationId, idempotencyKey: dto.idempotencyKey },
        include: { lines: { orderBy: { createdAt: 'asc' } } },
      })
      if (!raced) throw error
      if (this.storedPayloadFingerprint(raced) !== payloadFingerprint) {
        throw new ConflictException('این کلید یکتا پیش‌تر با محتوای متفاوتی ثبت شده است')
      }
      return { entry: this.toView(raced), replayed: true }
    }

    await this.audit.record(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        action: 'journal_entry.created',
        entityType: 'journal_entry',
        entityId: created.id,
        metadata: { lineCount: normalizedLines.length },
      },
    )

    return { entry: this.toView(created), replayed: false }
  }

  private async createEntryTransaction(
    entryId: string,
    actor: JournalActor,
    lines: JournalLineDraft[],
    entryDate: Date,
    dto: CreateJournalEntryDto,
  ): Promise<StoredEntry> {
    return this.prisma.$transaction(async (tx) => {
      await tx.journalEntry.create({
        data: {
          id: entryId,
          organizationId: actor.organizationId,
          status: ENTRY_STATUS.DRAFT,
          entryDate,
          description: dto.description ?? undefined,
          idempotencyKey: dto.idempotencyKey,
          version: 1,
        },
      })
      for (const line of lines) {
        await tx.journalLine.create({
          data: {
            id: randomUUID(),
            organizationId: actor.organizationId,
            entryId,
            accountId: line.accountId,
            side: line.side,
            amountMinor: minorUnitsToPrismaDecimal(line.amountMinor),
            memo: line.memo ?? null,
          },
        })
      }
      await tx.journalEntryEvent.create({
        data: {
          organizationId: actor.organizationId,
          entryId,
          eventType: 'CREATED',
          actorUserId: actor.id,
          afterState: { version: 1, lineCount: lines.length },
        },
      })
      const persisted = await tx.journalEntry.findUnique({
        where: { id: entryId },
        include: { lines: { orderBy: { createdAt: 'asc' } } },
      })
      if (!persisted) throw new Error('سند ایجادشده در تراکنش یافت نشد')
      return persisted
    })
  }

  async get(actor: JournalActor, entryId: string): Promise<JournalEntryView> {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, organizationId: actor.organizationId },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    })
    if (!entry) throw new NotFoundException('سند حسابداری یافت نشد')
    return this.toView(entry)
  }

  async list(actor: JournalActor, query: { page?: number; pageSize?: number }): Promise<JournalListResult> {
    const page = Math.max(1, Math.floor(query.page ?? 1))
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? DEFAULT_PAGE_SIZE)))
    const [items, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where: { organizationId: actor.organizationId, deletedAt: null },
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { lines: { orderBy: { createdAt: 'asc' } } },
      }),
      this.prisma.journalEntry.count({ where: { organizationId: actor.organizationId, deletedAt: null } }),
    ])
    return { total, items: items.map((entry) => this.toView(entry)) }
  }

  /**
   * Replaces the lines of a draft. The version check and the write are a single
   * conditional UPDATE (compare-and-set), so two concurrent editors with the same
   * version cannot both succeed.
   */
  async update(
    actor: JournalActor,
    entryId: string,
    dto: UpdateJournalEntryDto,
  ): Promise<JournalEntryView> {
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, organizationId: actor.organizationId, deletedAt: null },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    })
    if (!existing) throw new NotFoundException('سند حسابداری یافت نشد')
    if (existing.status !== ENTRY_STATUS.DRAFT) {
      throw new ConflictException('فقط پیش‌نویس قابل ویرایش است')
    }
    if (existing.version !== dto.version) {
      throw new ConflictException('نسخه سند با نسخهٔ ارسالی هم‌خوان نیست')
    }

    const normalizedLines = dto.lines
      ? this.normalizeLines(dto.lines)
      : existing.lines.map((line) => ({
          accountId: line.accountId,
          side: line.side,
          amountMinor: prismaDecimalToMinorUnits(line.amountMinor),
          memo: line.memo,
        }))
    validateJournalEntry({
      organizationId: actor.organizationId,
      entryDate: existing.entryDate,
      description: dto.description ?? existing.description,
      lines: normalizedLines,
    })

    const updated = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.journalEntry.updateMany({
        where: {
          id: entryId,
          organizationId: actor.organizationId,
          deletedAt: null,
          version: dto.version,
        },
        data: {
          version: { increment: 1 },
          description: dto.description ?? existing.description ?? undefined,
          updatedAt: new Date(),
        },
      })
      if (claim.count !== 1) {
        throw new ConflictException('نسخه سند با نسخهٔ ارسالی هم‌خوان نیست')
      }

      await tx.journalLine.deleteMany({ where: { entryId } })
      for (const line of normalizedLines) {
        await tx.journalLine.create({
          data: {
            id: randomUUID(),
            organizationId: actor.organizationId,
            entryId,
            accountId: line.accountId,
            side: line.side,
            amountMinor: minorUnitsToPrismaDecimal(line.amountMinor),
            memo: line.memo ?? null,
          },
        })
      }
      const entry = await tx.journalEntry.findUnique({
        where: { id: entryId },
        include: { lines: { orderBy: { createdAt: 'asc' } } },
      })
      if (!entry) throw new ConflictException('سند در طول ویرایش تغییر کرد')
      await tx.journalEntryEvent.create({
        data: {
          organizationId: actor.organizationId,
          entryId,
          eventType: 'UPDATED',
          actorUserId: actor.id,
          beforeState: { version: dto.version, lineCount: existing.lines.length },
          afterState: { version: entry.version, lineCount: normalizedLines.length },
        },
      })
      return entry
    })

    await this.audit.record(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        action: 'journal_entry.updated',
        entityType: 'journal_entry',
        entityId: entryId,
        metadata: { fromVersion: dto.version, toVersion: updated.version },
      },
    )
    return this.toView(updated)
  }

  async softDelete(actor: JournalActor, entryId: string, version: number): Promise<JournalEntryView> {
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, organizationId: actor.organizationId, deletedAt: null },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    })
    if (!existing) throw new NotFoundException('سند حسابداری یافت نشد')
    if (existing.status !== ENTRY_STATUS.DRAFT) {
      throw new ConflictException('فقط پیش‌نویس قابل حذف منطقی است')
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.journalEntry.updateMany({
        where: { id: entryId, organizationId: actor.organizationId, deletedAt: null, version },
        data: { deletedAt: new Date(), version: { increment: 1 }, updatedAt: new Date() },
      })
      if (claim.count !== 1) {
        throw new ConflictException('نسخه سند با نسخهٔ ارسالی هم‌خوان نیست')
      }
      const entry = await tx.journalEntry.findUnique({
        where: { id: entryId },
        include: { lines: { orderBy: { createdAt: 'asc' } } },
      })
      if (!entry) throw new ConflictException('سند در طول حذف منطقی تغییر کرد')
      await tx.journalEntryEvent.create({
        data: {
          organizationId: actor.organizationId,
          entryId,
          eventType: 'SOFT_DELETED',
          actorUserId: actor.id,
          beforeState: { version, lineCount: existing.lines.length },
          afterState: entry.deletedAt
            ? { version: entry.version, deletedAt: entry.deletedAt.toISOString() }
            : { version: entry.version },
          reason: 'حذف منطقی پیش‌نویس',
        },
      })
      return entry
    })

    await this.audit.record(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        action: 'journal_entry.soft_deleted',
        entityType: 'journal_entry',
        entityId: entryId,
        metadata: { fromVersion: version, toVersion: updated.version },
      },
    )
    return this.toView(updated)
  }

  async restore(actor: JournalActor, entryId: string, dto: VersionedActionDto): Promise<JournalEntryView> {
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, organizationId: actor.organizationId, deletedAt: { not: null } },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    })
    if (!existing) throw new NotFoundException('سند حذف‌شده یافت نشد')

    const updated = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.journalEntry.updateMany({
        where: {
          id: entryId,
          organizationId: actor.organizationId,
          deletedAt: { not: null },
          version: dto.version,
        },
        data: { deletedAt: null, version: { increment: 1 }, updatedAt: new Date() },
      })
      if (claim.count !== 1) {
        throw new ConflictException('نسخه سند با نسخهٔ ارسالی هم‌خوان نیست')
      }
      const entry = await tx.journalEntry.findUnique({
        where: { id: entryId },
        include: { lines: { orderBy: { createdAt: 'asc' } } },
      })
      if (!entry) throw new ConflictException('سند در طول بازیابی تغییر کرد')
      await tx.journalEntryEvent.create({
        data: {
          organizationId: actor.organizationId,
          entryId,
          eventType: 'RESTORED',
          actorUserId: actor.id,
          beforeState: existing.deletedAt
            ? { version: dto.version, deletedAt: existing.deletedAt.toISOString() }
            : { version: dto.version },
          afterState: { version: entry.version },
          reason: 'بازیابی پیش‌نویس',
        },
      })
      return entry
    })

    await this.audit.record(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        action: 'journal_entry.restored',
        entityType: 'journal_entry',
        entityId: entryId,
        metadata: { fromVersion: dto.version, toVersion: updated.version },
      },
    )
    return this.toView(updated)
  }

  private canonicalLines(lines: JournalLineDraft[]): CanonicalLine[] {
    return lines.map((line) => ({
      accountId: line.accountId,
      side: line.side,
      amountMinor: line.amountMinor.toString(),
      memo: line.memo ?? null,
    }))
  }

  /**
   * Deterministic representation of the fields that define an entry. Line
   * order is not part of the identity of a ledger document, so canonical lines
   * are sorted; amount strings are compared as minor-unit integers.
   */
  private canonicalPayload(entryDate: Date, description: string | null, lines: CanonicalLine[]): string {
    const sorted = [...lines].sort((left, right) =>
      JSON.stringify(left).localeCompare(JSON.stringify(right)),
    )
    return JSON.stringify({ entryDate: entryDate.toISOString().slice(0, 10), description, lines: sorted })
  }

  private storedPayloadFingerprint(entry: StoredEntry): string {
    return this.canonicalPayload(
      entry.entryDate,
      entry.description,
      entry.lines.map((line) => ({
        accountId: line.accountId,
        side: line.side,
        amountMinor: prismaDecimalToMinorUnits(line.amountMinor).toString(),
        memo: line.memo,
      })),
    )
  }

  private normalizeLines(
    lines: { accountId: string; side: string; amountMinor: string; memo?: string }[],
  ): JournalLineDraft[] {
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new BadRequestException('حداقل یک خط دفتر لازم است')
    }
    return lines.map((line) => {
      try {
        return {
          accountId: line.accountId,
          side: line.side as JournalLineSide,
          amountMinor: parseAmountMinorUnits(line.amountMinor),
          memo: line.memo ?? null,
        }
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error ? error.message : 'مبلغ خط دفتر نامعتبر است',
        )
      }
    })
  }

  private toView(entry: StoredEntry): JournalEntryView {
    return {
      id: entry.id,
      organizationId: entry.organizationId,
      status: entry.status,
      entryDate: entry.entryDate.toISOString(),
      description: entry.description,
      version: entry.version,
      idempotencyKey: entry.idempotencyKey,
      createdAt: entry.createdAt.toISOString(),
      updatedAt: entry.updatedAt.toISOString(),
      deletedAt: entry.deletedAt ? entry.deletedAt.toISOString() : null,
      lines: entry.lines.map((line) => {
        const minor = prismaDecimalToMinorUnits(line.amountMinor)
        return {
          id: line.id,
          accountId: line.accountId,
          side: line.side,
          amountMinor: minor.toString(),
          amountTomans: formatMinorUnitsAsDecimal(minor),
          memo: line.memo,
          createdAt: line.createdAt.toISOString(),
        }
      }),
    }
  }
}
