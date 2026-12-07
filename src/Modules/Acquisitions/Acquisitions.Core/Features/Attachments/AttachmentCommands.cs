using System.Text.RegularExpressions;
using GEMI.Modules.Acquisitions.Core.Features.Orders;
using GEMI.SharedKernel.Application;
using GEMI.SharedKernel.Persistence;
using GEMI.SharedKernel.Security;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace GEMI.Modules.Acquisitions.Core.Features.Attachments;

/// <summary>
/// Dossier des documents scannés (lib/uploads-dir.js) : « uploads/acquisitions » à côté de la base, jamais dans le
/// dossier de l'application. Les anciennes versions les rangeaient dans wwwroot/uploads/acquisitions (encore lu).
/// </summary>
public sealed class AcquisitionUploads(IConfiguration configuration, IHostEnvironment environment)
{
    /// <summary>Préfixe d'URL conservé dans acquisition_attachments.file_path.</summary>
    public const string UrlPrefix = "/uploads/acquisitions/";

    public string Directory => Path.Combine(
        Path.GetDirectoryName(SqliteDatabase.FilePath(configuration, environment)) ?? environment.ContentRootPath, "uploads", "acquisitions");

    private string LegacyDirectory => Path.Combine(environment.ContentRootPath, "wwwroot", "uploads", "acquisitions");

    public string Ensure()
    {
        System.IO.Directory.CreateDirectory(Directory);
        return Directory;
    }

    /// <summary>Chemin disque d'une pièce (« /uploads/acquisitions/x.pdf » ou « x.pdf »), ou null.</summary>
    public string? Resolve(string? fileOrUrl)
    {
        var name = Path.GetFileName((fileOrUrl ?? "").Replace('\\', '/'));
        if (string.IsNullOrEmpty(name) || name is "." or "..") return null;
        foreach (var directory in new[] { Directory, LegacyDirectory })
        {
            var candidate = Path.Combine(directory, name);
            if (File.Exists(candidate)) return candidate;
        }
        return null;
    }
}

/// <summary>Pièces jointes d'un ordre (GET /api/acquisitions/attachments?order_id=).</summary>
public sealed record GetAttachmentsQuery(string OrderId) : IQuery<IReadOnlyList<AcquisitionAttachmentRow>>;

/// <summary>Fichier d'une pièce enregistrée, pour l'affichage ou le téléchargement (app/uploads/acquisitions/[name]).</summary>
public sealed record GetAttachmentFileQuery(string Name) : IQuery<AttachmentFile?>;

public sealed record AttachmentFile(string Path, string FileName, string ContentType);

/// <summary>POST /api/acquisitions/attachments : document scanné d'une étape (30 Mo au plus).</summary>
public sealed record UploadAttachmentCommand(string OrderId, string Step, string? Notes, string FileName, string? ContentType, byte[] Content)
    : ICommand<string>;

/// <summary>DELETE /api/acquisitions/attachments?id= : la pièce et son fichier.</summary>
public sealed record DeleteAttachmentCommand(string Id) : ICommand<string>;

internal sealed partial class AttachmentHandlers(IDbSession db, ICurrentUser user, IAuditLog audit, AcquisitionUploads uploads)
    : IQueryHandler<GetAttachmentsQuery, IReadOnlyList<AcquisitionAttachmentRow>>,
      IQueryHandler<GetAttachmentFileQuery, AttachmentFile?>,
      ICommandHandler<UploadAttachmentCommand, string>,
      ICommandHandler<DeleteAttachmentCommand, string>
{
    private static readonly Dictionary<string, string> MimeByExtension = new(StringComparer.OrdinalIgnoreCase)
    {
        [".pdf"] = "application/pdf", [".png"] = "image/png", [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg",
        [".doc"] = "application/msword", [".docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        [".xls"] = "application/vnd.ms-excel", [".xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };

    private sealed class OrderRef
    {
        public string Id { get; set; } = "";
        public string Kind { get; set; } = "";
        public string ReferenceNumber { get; set; } = "";
    }

    private sealed class AttachmentRef
    {
        public string Id { get; set; } = "";
        public string OrderId { get; set; } = "";
        public string FileName { get; set; } = "";
        public string FilePath { get; set; } = "";
        public string? FileType { get; set; }
        public string Kind { get; set; } = "";
    }

    public async Task<IReadOnlyList<AcquisitionAttachmentRow>> HandleAsync(GetAttachmentsQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        return await db.QueryAsync<AcquisitionAttachmentRow>("""
            SELECT id, order_id, step, file_name, file_path, file_size, file_type, notes, created_at
            FROM acquisition_attachments WHERE order_id = @orderId ORDER BY created_at DESC
            """, new { orderId = (query.OrderId ?? "").Trim() });
    }

    public async Task<AttachmentFile?> HandleAsync(GetAttachmentFileQuery query, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        var name = Path.GetFileName(query.Name ?? "");
        var attachment = await db.QueryFirstOrDefaultAsync<AttachmentRef>(
            "SELECT id, order_id, file_name, file_path, file_type FROM acquisition_attachments WHERE file_path = @path",
            new { path = $"{AcquisitionUploads.UrlPrefix}{name}" });
        var path = attachment is null ? null : uploads.Resolve(name);
        if (attachment is null || path is null) return null;
        // file_type : type MIME du navigateur, ou l'extension quand il n'en a pas donné.
        var type = attachment.FileType ?? "";
        var contentType = type.Contains('/') ? type : MimeByExtension.GetValueOrDefault(type, "application/octet-stream");
        return new AttachmentFile(path, string.IsNullOrEmpty(attachment.FileName) ? name : attachment.FileName, contentType);
    }

    public async Task<string> HandleAsync(UploadAttachmentCommand command, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        var orderId = (command.OrderId ?? "").Trim();
        if (orderId.Length == 0) throw new BusinessRuleException("معرف ملف التحقيق مطلوب", 400);
        var order = await db.QueryFirstOrDefaultAsync<OrderRef>(
            "SELECT id, kind, reference_number FROM acquisition_orders WHERE id = @orderId", new { orderId })
            ?? throw new BusinessRuleException("ملف التحقيق غير موجود", 404);
        if (!user.CanPerform(order.Kind == "consumable" ? Operation.Consumables : Operation.Equipment))
        {
            throw new BusinessRuleException("ليس لديك صلاحية إرفاق وثائق في هذا القسم", 403);
        }
        if (string.IsNullOrWhiteSpace(command.FileName) || command.Content.Length == 0)
        {
            throw new BusinessRuleException("يرجى اختيار ملف صالح للتحميل", 400);
        }
        if (command.Content.Length > 30 * 1024 * 1024) throw new BusinessRuleException("حجم الملف يجب ألا يتجاوز 30 ميغابايت", 400);

        var id = $"att-{Guid.NewGuid()}";
        var originalName = Path.GetFileName(command.FileName);
        var extension = Path.GetExtension(originalName).ToLowerInvariant();
        var baseName = UnsafeChars().Replace(Path.GetFileNameWithoutExtension(originalName), "_");
        if (baseName.Length > 50) baseName = baseName[..50];
        var fileName = $"{id}_{baseName}{extension}";
        await File.WriteAllBytesAsync(Path.Combine(uploads.Ensure(), fileName), command.Content, cancellationToken);

        var step = string.IsNullOrWhiteSpace(command.Step) ? "general" : command.Step.Trim();
        await db.ExecuteAsync("""
            INSERT INTO acquisition_attachments (id, order_id, step, file_name, file_path, file_size, file_type, notes, created_at)
            VALUES (@id, @orderId, @step, @originalName, @path, @size, @type, @notes, CURRENT_TIMESTAMP)
            """, new
        {
            id, orderId, step, originalName, path = $"{AcquisitionUploads.UrlPrefix}{fileName}", size = command.Content.LongLength,
            type = string.IsNullOrEmpty(command.ContentType) ? extension : command.ContentType,
            notes = string.IsNullOrWhiteSpace(command.Notes) ? null : command.Notes.Trim(),
        });
        await audit.WriteAsync(user.UserId, "UPLOAD_ACQUISITION_ATTACHMENT", "AcquisitionAttachment", id,
            new { order_id = orderId, step, file_name = originalName, file_size = command.Content.LongLength }, user.IpAddress);
        return "تم تحميل وإرفاق الوثيقة الممسوحة بنجاح";
    }

    public async Task<string> HandleAsync(DeleteAttachmentCommand command, CancellationToken cancellationToken = default)
    {
        if (!user.IsAuthenticated) throw new BusinessRuleException("غير مصرح بالدخول", 401);
        var id = (command.Id ?? "").Trim();
        if (id.Length == 0) throw new BusinessRuleException("معرف المرفق مطلوب", 400);
        var attachment = await db.QueryFirstOrDefaultAsync<AttachmentRef>("""
            SELECT a.id, a.order_id, a.file_name, a.file_path, a.file_type, o.kind
            FROM acquisition_attachments a JOIN acquisition_orders o ON o.id = a.order_id
            WHERE a.id = @id
            """, new { id }) ?? throw new BusinessRuleException("الملف المرفق غير موجود", 404);
        if (!user.CanPerform(attachment.Kind == "consumable" ? Operation.Consumables : Operation.Equipment))
        {
            throw new BusinessRuleException("ليس لديك صلاحية حذف هذه الوثيقة", 403);
        }
        try
        {
            if (uploads.Resolve(attachment.FilePath) is { } path) File.Delete(path);
        }
        catch (IOException)
        {
            // Le fichier peut être ouvert ailleurs : la pièce est retirée quand même, comme dans la version d'origine.
        }
        catch (UnauthorizedAccessException)
        {
        }
        await db.ExecuteAsync("DELETE FROM acquisition_attachments WHERE id = @id", new { id });
        await audit.WriteAsync(user.UserId, "DELETE_ACQUISITION_ATTACHMENT", "AcquisitionAttachment", id,
            new { order_id = attachment.OrderId, file_name = attachment.FileName }, user.IpAddress);
        return "تم حذف الوثيقة المرفقة بنجاح";
    }

    [GeneratedRegex(@"[^a-zA-Z0-9_\-؀-ۿ]")]
    private static partial Regex UnsafeChars();
}
