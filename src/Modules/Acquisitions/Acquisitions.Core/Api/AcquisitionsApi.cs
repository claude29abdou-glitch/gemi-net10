using GEMI.Modules.Acquisitions.Contracts;
using GEMI.SharedKernel.Persistence;

namespace GEMI.Modules.Acquisitions.Core.Api;

internal sealed class AcquisitionsApi(IDbSession db) : IAcquisitionsApi
{
    public async Task<string> EnsureEquipmentOrderForC11Async(EquipmentOrderForC11 o)
    {
        var existing = string.IsNullOrEmpty(o.OmNumber) ? null : await db.ExecuteScalarAsync<string>("""
            SELECT id FROM acquisition_orders
            WHERE reference_number = @OmNumber AND kind = 'equipment' AND (c11_document_id IS NULL OR c11_document_id = @C11DocumentId) LIMIT 1
            """, o);
        if (existing is not null)
        {
            await db.ExecuteAsync("""
                UPDATE acquisition_orders
                SET c11_document_id = COALESCE(c11_document_id, @C11DocumentId),
                    exit_voucher_number = COALESCE(exit_voucher_number, @ExitVoucherNumber),
                    exit_voucher_date = COALESCE(exit_voucher_date, @ExitVoucherDate),
                    status = 'Received', updated_at = CURRENT_TIMESTAMP
                WHERE id = @id
                """, new { id = existing, o.C11DocumentId, ExitVoucherNumber = Null(o.ExitVoucherNumber), ExitVoucherDate = Null(o.ExitVoucherDate) });
            return existing;
        }
        var id = $"acq-{Guid.NewGuid()}";
        await db.ExecuteAsync("""
            INSERT INTO acquisition_orders (
              id, kind, reference_number, reference_date, plan_year, is_out_of_plan, supplier_unit_id, receiving_unit_id,
              status, c11_document_id, exit_voucher_number, exit_voucher_date, received_at, created_by)
            VALUES (@id, 'equipment', @reference, @date, @planYear, @IsOutOfPlan, @SupplierUnitId, @ReceivingUnitId,
              'Received', @C11DocumentId, @exitNumber, @exitDate, @receivedAt, @CreatedBy)
            """, new
        {
            id, reference = o.OmNumber ?? "", date = Null(o.OmDate), planYear = Null(o.PlanYear), o.IsOutOfPlan, o.SupplierUnitId,
            o.ReceivingUnitId, o.C11DocumentId, exitNumber = Null(o.ExitVoucherNumber), exitDate = Null(o.ExitVoucherDate),
            receivedAt = Null(o.ExitVoucherDate) ?? Null(o.OmDate), o.CreatedBy,
        });
        return id;
    }

    public Task AddReceivedOrderLineAsync(string orderId, int lineOrder, string designation) =>
        db.ExecuteAsync("""
            INSERT INTO acquisition_order_lines (id, order_id, line_order, designation, quantity, quantity_received)
            VALUES (@id, @orderId, @lineOrder, @designation, 1, 1)
            """, new { id = $"acql-{Guid.NewGuid()}", orderId, lineOrder, designation });

    private static string? Null(string? value) => string.IsNullOrEmpty(value) ? null : value;
}
