using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using GEMI.Modules.Equipements.Core.Features.Registry;
using QRCoder;

namespace GEMI.Modules.Equipements.Web.Components;

/// <summary>Codes QR des étiquettes, générés hors ligne (équivalent de QRCode.toDataURL côté navigateur).</summary>
public static class QrCodeImage
{
    private static readonly JsonSerializerOptions PayloadOptions = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    /// <summary>qrPayload : contenu JSON lu par les scanners (mêmes clés et même ordre que l'original).</summary>
    public static string Payload(EquipmentListItem equipment) => JsonSerializer.Serialize(new
    {
        v = 1,
        type = "LOGECI-EQUIPMENT",
        inventory = equipment.InventoryNumber ?? "",
        name = equipment.Designation ?? "",
        serial = equipment.SerialNumber ?? "",
        brand = equipment.Brand ?? "",
        model = equipment.Model ?? "",
    }, PayloadOptions);

    /// <summary>Image SVG (data URI) : correction d'erreur M, marge de 2 modules, noir sur blanc.</summary>
    public static string DataUri(string payload, int margin = 2)
    {
        using var generator = new QRCodeGenerator();
        using var data = generator.CreateQrCode(payload, QRCodeGenerator.ECCLevel.M);
        // ModuleMatrix inclut une zone blanche de 4 modules : seule la marge demandée est conservée.
        var matrix = data.ModuleMatrix;
        const int builtIn = 4;
        var size = matrix.Count - 2 * builtIn;
        var total = size + 2 * margin;
        var path = new StringBuilder();
        for (var y = 0; y < size; y++)
        {
            var row = matrix[y + builtIn];
            for (var x = 0; x < size; x++)
            {
                if (row[x + builtIn]) path.Append($"M{x + margin} {y + margin}h1v1h-1z");
            }
        }
        var svg = $"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {total} {total}\" width=\"320\" height=\"320\" shape-rendering=\"crispEdges\">" +
                  $"<rect width=\"{total}\" height=\"{total}\" fill=\"#ffffff\"/><path fill=\"#000000\" d=\"{path}\"/></svg>";
        return "data:image/svg+xml;base64," + Convert.ToBase64String(Encoding.UTF8.GetBytes(svg));
    }
}
