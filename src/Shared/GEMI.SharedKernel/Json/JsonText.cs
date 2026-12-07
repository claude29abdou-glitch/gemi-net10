using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace GEMI.SharedKernel.Json;

/// <summary>JSON stocké en base comme le faisait JSON.stringify : lettres arabes et accentuées non échappées.</summary>
public static class JsonText
{
    public static readonly JsonSerializerOptions Options = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public static string Serialize<T>(T value) => JsonSerializer.Serialize(value, Options);

    public static string Write(JsonNode node) => node.ToJsonString(Options);
}
