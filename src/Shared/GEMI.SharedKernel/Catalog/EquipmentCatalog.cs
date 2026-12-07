using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace GEMI.SharedKernel.Catalog;

/// <summary>Champ technique d'une catégorie (ex-field() de lib/metadata-fields.js).</summary>
public sealed record MetadataField(
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("label_ar")] string LabelAr,
    [property: JsonPropertyName("label_fr")] string LabelFr,
    [property: JsonPropertyName("type")] string Type = "text",
    [property: JsonPropertyName("unit")] string Unit = "");

/// <summary>Catégorie vue par les écrans (code, libellés, famille, schéma de métadonnées).</summary>
public sealed record CategoryRef(
    string Id, string Code, string? Name, string? NameFr, string? NameAr,
    string? MetadataSchema = null, string? FamilyKey = null, string? FamilyFr = null, string? FamilyAr = null, string? FamilyIcon = null)
    : GEMI.SharedKernel.Import.IImportMatchable;

public sealed record CategoryFamilyGroup(string FamilyKey, string FamilyLabel, string Icon, int Order, IReadOnlyList<CategoryRef> Categories);

public sealed record ComponentTypeInfo(
    [property: JsonPropertyName("value")] string Value,
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("label_ar")] string LabelAr,
    [property: JsonPropertyName("label_fr")] string LabelFr);

/// <summary>
/// Référentiel des catégories, gabarits techniques et types de composants : portage de lib/metadata-fields.js,
/// lib/comprehensive-categories.js et lib/equipment-components.js. Les tables de données sont reprises telles
/// quelles dans Resources/catalog.json (extraites des fichiers JS d'origine).
/// </summary>
public static partial class EquipmentCatalog
{
    private sealed record FamilyDef(
        [property: JsonPropertyName("key")] string Key,
        [property: JsonPropertyName("label_fr")] string LabelFr,
        [property: JsonPropertyName("label_ar")] string LabelAr,
        [property: JsonPropertyName("icon")] string? Icon);

    private sealed record CodeFamily(
        [property: JsonPropertyName("family_key")] string FamilyKey,
        [property: JsonPropertyName("family_fr")] string FamilyFr,
        [property: JsonPropertyName("family_ar")] string FamilyAr,
        [property: JsonPropertyName("family_icon")] string? FamilyIcon);

    private sealed record CatalogData(
        [property: JsonPropertyName("equipmentTemplates")] Dictionary<string, MetadataField[]> EquipmentTemplates,
        [property: JsonPropertyName("consumableTemplates")] Dictionary<string, MetadataField[]> ConsumableTemplates,
        [property: JsonPropertyName("frCategoryNames")] Dictionary<string, string> FrCategoryNames,
        [property: JsonPropertyName("arCategoryNames")] Dictionary<string, string> ArCategoryNames,
        [property: JsonPropertyName("equipmentFamilies")] FamilyDef[] EquipmentFamilies,
        [property: JsonPropertyName("consumableFamilies")] FamilyDef[] ConsumableFamilies,
        [property: JsonPropertyName("equipmentCodes")] Dictionary<string, CodeFamily> EquipmentCodes,
        [property: JsonPropertyName("consumableCodes")] Dictionary<string, CodeFamily> ConsumableCodes,
        [property: JsonPropertyName("componentTypes")] ComponentTypeInfo[] ComponentTypes,
        [property: JsonPropertyName("compositionProfiles")] ComponentTypeInfo[] CompositionProfiles);

    private static readonly CatalogData Data = Load();

    private static CatalogData Load()
    {
        using var stream = typeof(EquipmentCatalog).Assembly.GetManifestResourceStream("GEMI.catalog.json")!;
        return JsonSerializer.Deserialize<CatalogData>(stream)!;
    }

    public static IReadOnlyDictionary<string, MetadataField[]> EquipmentTemplates => Data.EquipmentTemplates;
    public static IReadOnlyDictionary<string, MetadataField[]> ConsumableTemplates => Data.ConsumableTemplates;
    public static IReadOnlyList<ComponentTypeInfo> ComponentTypes => Data.ComponentTypes;
    /// <summary>EQUIPMENT_COMPOSITION_PROFILES (même forme value / label_fr / label_ar que les types de composants).</summary>
    public static IReadOnlyList<ComponentTypeInfo> CompositionProfiles => Data.CompositionProfiles;

    // ---------------------------------------------------------------- Métadonnées

    /// <summary>metadataFieldsForCategory : schéma enregistré sur la catégorie, sinon gabarit du code.</summary>
    public static IReadOnlyList<MetadataField> MetadataFieldsFor(string? code, string? metadataSchema, bool consumable = false)
    {
        if (!string.IsNullOrWhiteSpace(metadataSchema))
        {
            try
            {
                var saved = JsonSerializer.Deserialize<MetadataField[]>(metadataSchema);
                if (saved is { Length: > 0 }) return saved;
            }
            catch (JsonException) { }
        }
        var templates = consumable ? Data.ConsumableTemplates : Data.EquipmentTemplates;
        return templates.TryGetValue((code ?? "").ToUpperInvariant(), out var fields) ? fields : [];
    }

    /// <summary>parseJsonObject : objet JSON, sinon objet vide.</summary>
    public static JsonObject ParseJsonObject(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return [];
        try
        {
            return JsonNode.Parse(value) as JsonObject ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    /// <summary>cleanMetadata : ne garde que les champs du gabarit, non vides, textes nettoyés.</summary>
    public static JsonObject CleanMetadata(JsonObject source, IEnumerable<MetadataField> fields)
    {
        var result = new JsonObject();
        foreach (var field in fields)
        {
            if (!source.TryGetPropertyValue(field.Key, out var node) || node is null) continue;
            if (node is JsonValue v && v.TryGetValue<string>(out var text))
            {
                if (string.IsNullOrWhiteSpace(text)) continue;
                result[field.Key] = text.Trim();
            }
            else
            {
                if (string.IsNullOrWhiteSpace(node.ToJsonString().Trim('"'))) continue;
                result[field.Key] = node.DeepClone();
            }
        }
        return result;
    }

    /// <summary>Texte d'une valeur de métadonnée telle qu'affichée par React ({metadata[key]}).</summary>
    public static string MetadataText(JsonNode? node) => node switch
    {
        null => "",
        JsonValue v when v.TryGetValue<string>(out var s) => s,
        _ => node.ToJsonString(),
    };

    // ---------------------------------------------------------------- Libellés

    /// <summary>getCategoryDisplayName(string) : code ou libellé connu → libellé de la langue.</summary>
    public static string CategoryDisplayName(string? category, string lang)
    {
        if (string.IsNullOrEmpty(category)) return "—";
        var isFr = lang == "fr";
        var code = category.ToUpperInvariant();
        if (isFr && Data.FrCategoryNames.TryGetValue(code, out var fr0)) return fr0;
        if (!isFr && Data.ArCategoryNames.TryGetValue(code, out var ar0)) return ar0;
        foreach (var (c, fr) in Data.FrCategoryNames)
        {
            if (string.Equals(category, c, StringComparison.OrdinalIgnoreCase) || string.Equals(category, fr, StringComparison.OrdinalIgnoreCase))
            {
                return isFr ? fr : Data.ArCategoryNames.GetValueOrDefault(c, category);
            }
        }
        return category;
    }

    /// <summary>getCategoryDisplayName(objet).</summary>
    public static string CategoryDisplayName(CategoryRef? category, string lang)
    {
        if (category is null) return "—";
        var code = (category.Code ?? "").ToUpperInvariant();
        if (lang == "fr")
        {
            return NonEmpty(category.NameFr) ?? Data.FrCategoryNames.GetValueOrDefault(code) ?? NonEmpty(category.Name) ?? "—";
        }
        return NonEmpty(category.NameAr) ?? Data.ArCategoryNames.GetValueOrDefault(code) ?? NonEmpty(category.Name) ?? "—";
    }

    private static readonly Dictionary<string, string> FrWarehouseNames = new()
    {
        ["MAG-MAIN"] = "Magasin Principal", ["MAG-02"] = "Magasin 2", ["WH-MAIN-01"] = "Magasin Principal",
        ["WH-CONS-02"] = "Magasin 2", ["LOC-MAIN"] = "Magasin Principal", ["LOC-02"] = "Magasin 2",
        ["المخزن الرئيسي"] = "Magasin Principal", ["المخزن 2"] = "Magasin 2", ["المخزن 02"] = "Magasin 2", ["موزع"] = "Déployé",
    };

    private static readonly Dictionary<string, string> ArWarehouseNames = new()
    {
        ["MAG-MAIN"] = "المخزن الرئيسي", ["MAG-02"] = "المخزن 2", ["WH-MAIN-01"] = "المخزن الرئيسي",
        ["WH-CONS-02"] = "المخزن 2", ["LOC-MAIN"] = "المخزن الرئيسي", ["LOC-02"] = "المخزن 2",
        ["MAGASIN PRINCIPAL"] = "المخزن الرئيسي", ["MAGASIN 2"] = "المخزن 2", ["DISTRIBUÉ"] = "موزع",
        ["DÉPLOYÉ"] = "موزع", ["DEPLOYE"] = "موزع",
    };

    /// <summary>getWarehouseDisplayName(string).</summary>
    public static string WarehouseDisplayName(string? warehouse, string lang)
    {
        if (string.IsNullOrEmpty(warehouse)) return "—";
        var raw = warehouse.Trim();
        var upper = raw.ToUpperInvariant();
        if (lang == "fr")
        {
            return FrWarehouseNames.GetValueOrDefault(raw) ?? FrWarehouseNames.GetValueOrDefault(upper) ?? raw;
        }
        return ArWarehouseNames.GetValueOrDefault(upper) ?? ArWarehouseNames.GetValueOrDefault(raw) ?? raw;
    }

    /// <summary>getWarehouseDisplayName(objet) pour un emplacement {id, code, name, name_fr, name_ar}.</summary>
    public static string WarehouseDisplayName(string? id, string? code, string? name, string? nameFr, string? nameAr, string lang)
    {
        var c = (code ?? "").ToUpperInvariant();
        var i = (id ?? "").ToUpperInvariant();
        var n = name ?? "";
        if (lang == "fr")
        {
            return NonEmpty(nameFr) ?? FrWarehouseNames.GetValueOrDefault(c) ?? FrWarehouseNames.GetValueOrDefault(i)
                ?? FrWarehouseNames.GetValueOrDefault(n) ?? NonEmpty(n) ?? "—";
        }
        return NonEmpty(nameAr) ?? ArWarehouseNames.GetValueOrDefault(c) ?? ArWarehouseNames.GetValueOrDefault(i) ?? NonEmpty(n) ?? "—";
    }

    // ---------------------------------------------------------------- Familles

    private static (string Key, string Label, string Icon) FamilyOf(CategoryRef category, string lang, bool consumable)
    {
        var isFr = lang == "fr";
        if (!string.IsNullOrEmpty(category.FamilyKey))
        {
            return (category.FamilyKey,
                (isFr ? NonEmpty(category.FamilyFr) ?? category.FamilyAr : NonEmpty(category.FamilyAr) ?? category.FamilyFr) ?? "",
                NonEmpty(category.FamilyIcon) ?? "📁");
        }
        var code = (category.Code ?? "").ToUpperInvariant();
        var codes = consumable ? Data.ConsumableCodes : Data.EquipmentCodes;
        if (codes.TryGetValue(code, out var master))
        {
            return (master.FamilyKey, isFr ? master.FamilyFr : master.FamilyAr, NonEmpty(master.FamilyIcon) ?? "📁");
        }
        return ("other", isFr ? "Autres catégories" : "أصناف وتجهيزات أخرى", "📦");
    }

    /// <summary>groupCategoriesByFamily (isConsumable null = détection automatique).</summary>
    public static IReadOnlyList<CategoryFamilyGroup> GroupByFamily(IEnumerable<CategoryRef> categories, string lang, bool? isConsumable = null)
    {
        var list = categories.ToList();
        if (list.Count == 0) return [];
        var isFr = lang == "fr";
        var consumable = isConsumable ?? list.Any(c =>
        {
            var code = (c.Code ?? "").ToUpperInvariant();
            return Data.ConsumableCodes.ContainsKey(code) && !Data.EquipmentCodes.ContainsKey(code);
        });

        var groups = new Dictionary<string, (string Label, string Icon, int Order, List<CategoryRef> Items)>();
        var order = 1;
        foreach (var f in consumable ? Data.ConsumableFamilies : Data.EquipmentFamilies)
        {
            groups[f.Key] = (isFr ? f.LabelFr : f.LabelAr, NonEmpty(f.Icon) ?? "📁", order++, []);
        }
        foreach (var category in list)
        {
            var (key, label, icon) = FamilyOf(category, lang, consumable);
            if (!groups.TryGetValue(key, out var group))
            {
                group = (string.IsNullOrEmpty(label) ? (isFr ? "Autres" : "أخرى") : label, icon, 900, []);
                groups[key] = group;
            }
            group.Items.Add(category);
        }
        return groups.Where(g => g.Value.Items.Count > 0)
            .OrderBy(g => g.Value.Order)
            .Select(g => new CategoryFamilyGroup(g.Key, g.Value.Label, g.Value.Icon, g.Value.Order, g.Value.Items))
            .ToList();
    }

    // ---------------------------------------------------------------- Désignation

    /// <summary>getCategoryKeyword(objet).</summary>
    public static string CategoryKeyword(CategoryRef? category)
    {
        if (category is null) return "";
        var code = (category.Code ?? "").ToUpperInvariant();
        var name = $"{category.Name} {category.NameFr} {category.NameAr}".ToLowerInvariant();
        bool N(string s) => name.Contains(s, StringComparison.Ordinal);

        if (code == "WORKSTATION" || N("workstation")) return "Workstation";
        if (code is "PC-PORT" or "PC-RUGGED" || N("laptop") || N("محمول")) return "Laptop";
        if (code == "PC-DESK" || N("desktop") || N("مكتبي")) return "Desktop";
        if (code == "TABLETS" || N("tablet")) return "Tablette";
        if (code == "BLADE-SYSTEM" || N("blade")) return "Lame Blade";
        if (code == "BAY-RACK" || N("baie")) return "Baie 19\"";
        if (code == "CCTV-SYSTEM" || N("cctv")) return "NVR";
        if (code == "VISIO-CONF" || N("visio")) return "Visioconférence";
        if (code == "INTERACTIVE-DISP" || N("interact")) return "Écran Interactif";
        if (code == "PROJECTORS" || N("projector")) return "Vidéoprojecteur";
        if (code is "SERVERS" or "SERVERS-RACK" || N("server") || N("خادم")) return "Serveur";
        if (code == "STORAGE-SAN-NAS" || N("san") || N("nas")) return "Stockage SAN/NAS";
        if (code == "MFD-COPIERS" || N("copier") || N("photocopieur")) return "Photocopieur MFD";
        if (code == "SCANNERS" || N("scanner")) return "Scanner";
        if (code == "BARCODE-BADGE" || N("badge")) return "Imprimante Badges";
        if (code.StartsWith("PRINTERS", StringComparison.Ordinal) || N("print") || N("طابع")) return "Imprimante";
        if (code == "SWITCHES" || N("switch")) return "Switch";
        if (code == "ROUTERS" || N("router")) return "Routeur";
        if (code == "FIREWALL" || N("firewall")) return "Pare-feu";
        if (code == "WIFI-AP" || N("wifi")) return "Point d’accès Wi-Fi";
        if (code == "NETWORK" || N("شبك")) return "Équipement Réseau";
        if (code == "UPS" || N("onduleur") || N("مغذي")) return "Onduleur";
        if (code == "PDU" || N("pdu")) return "PDU";
        if (code == "KVM" || N("kvm")) return "KVM";
        if (code == "ACCESS-CONTROL" || N("access") || N("بصم")) return "Pointeuse";
        if (code == "SHREDDERS" || N("shred")) return "Destructeur";
        if (code == "DISPLAYS" || N("monitor") || N("screen") || N("شاش")) return "Écran";
        if (code == "RAM" || N("ram") || N("ذاكر")) return "Mémoire RAM";
        if (code == "GPU" || N("gpu") || N("رسومي")) return "Carte Graphique";
        if (code == "NIC" || N("nic")) return "Carte Réseau";
        if (code == "PSU" || N("psu")) return "Alimentation PSU";

        var rawText = NonEmpty(category.NameAr) ?? NonEmpty(category.Name) ?? NonEmpty(category.NameFr) ?? "";
        var match = Parenthesized().Match(rawText);
        if (match.Success && match.Groups[1].Value.Length > 0)
        {
            var latin = match.Groups[1].Value.Trim();
            if (latin.EndsWith('s') && !latin.EndsWith("ss", StringComparison.Ordinal) && latin.Length > 3) latin = latin[..^1];
            return latin;
        }
        return (NonEmpty(category.NameFr) ?? NonEmpty(category.Name) ?? NonEmpty(category.NameAr) ?? "").Trim();
    }

    private static readonly HashSet<string> CommonUppercaseTerms =
    [
        "dell", "hp", "ibm", "asus", "acer", "msi", "lg", "apc", "nec", "dlink", "sony", "cisco",
        "pc", "ups", "ram", "cpu", "ssd", "hdd", "usb", "lan", "wifi",
    ];

    private static string FormatSingleWord(string word)
    {
        if (CommonUppercaseTerms.Contains(word.ToLowerInvariant())) return word.ToUpperInvariant();
        if (LettersOnly().IsMatch(word))
        {
            if (word.Length <= 3) return word.ToUpperInvariant();
            return char.ToUpperInvariant(word[0]) + word[1..];
        }
        if (LettersAndDigits().IsMatch(word)) return word.ToUpperInvariant();
        return word;
    }

    /// <summary>autoCapitalizeTerm.</summary>
    public static string AutoCapitalize(string? text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        return string.Join(' ', Whitespace().Split(text).Select(token =>
            token.Contains('-') ? string.Join('-', token.Split('-').Select(FormatSingleWord)) : FormatSingleWord(token)));
    }

    /// <summary>composeEquipmentDesignation : « Mot-clé de catégorie + Marque + Modèle ».</summary>
    public static string ComposeDesignation(CategoryRef? category, string? brand, string? model)
    {
        var parts = new List<string>();
        var keyword = CategoryKeyword(category);
        if (!string.IsNullOrEmpty(keyword)) parts.Add(keyword);
        if (!string.IsNullOrWhiteSpace(brand)) parts.Add(AutoCapitalize(brand.Trim()));
        if (!string.IsNullOrWhiteSpace(model)) parts.Add(AutoCapitalize(model.Trim()));
        return string.Join(' ', parts).Trim();
    }

    /// <summary>suggestNextInventoryNumber.</summary>
    public static string SuggestNextInventoryNumber(string? current, IEnumerable<string?> existing)
    {
        if (string.IsNullOrEmpty(current)) return "";
        var clean = current.Trim();
        var set = new HashSet<string>(existing.Select(n => (n ?? "").Trim().ToUpperInvariant()));
        var match = TrailingDigits().Match(clean);
        if (!match.Success)
        {
            var candidate0 = $"{clean}-2";
            if (!set.Contains(candidate0.ToUpperInvariant())) return candidate0;
            var i = 3;
            while (set.Contains($"{clean}-{i}".ToUpperInvariant())) i++;
            return $"{clean}-{i}";
        }
        var prefix = match.Groups[1].Value;
        var digits = match.Groups[2].Value;
        var next = long.Parse(digits) + 1;
        var candidate = prefix + next.ToString().PadLeft(digits.Length, '0');
        while (set.Contains(candidate.ToUpperInvariant()))
        {
            next++;
            candidate = prefix + next.ToString().PadLeft(digits.Length, '0');
        }
        return candidate;
    }

    // ---------------------------------------------------------------- Composants

    public static readonly string[] SerialLessComponentTypes = ["VIDEO_CABLE", "POWER_CABLE", "NETWORK_CABLE"];

    public static bool IsSerialLessComponentType(string? type) => SerialLessComponentTypes.Contains((type ?? "").ToUpperInvariant());

    private static readonly HashSet<string> RepeatableAccessoryTypes =
        ["KEYBOARD", "MOUSE", "POWER_ADAPTER", "BATTERY", "VIDEO_CABLE", "POWER_CABLE", "NETWORK_CABLE"];

    /// <summary>allowsRepeatedAccessoryNumber : une référence d'accessoire peut se répéter dans le champ S/N.</summary>
    public static bool AllowsRepeatedAccessoryNumber(string? componentType, string? designation)
    {
        if (RepeatableAccessoryTypes.Contains((componentType ?? "").ToUpperInvariant())) return true;
        return AccessoryWords().IsMatch((designation ?? "").ToLowerInvariant());
    }

    public static bool IsSystemUnitComponent(string? componentType) =>
        (componentType ?? "").ToUpperInvariant() is "SYSTEM_UNIT" or "CENTRAL_UNIT";

    /// <summary>getComponentTypeLabel.</summary>
    public static string ComponentTypeLabel(string? type, string lang)
    {
        var match = Data.ComponentTypes.FirstOrDefault(t => t.Value == type);
        if (match is null) return lang == "fr" ? "Autre Composant" : "مكوّن آخر";
        return lang == "fr" ? match.LabelFr : match.LabelAr;
    }

    /// <summary>Code de catégorie visé par un type de composant (début de getDefaultCategoryForComponentType).</summary>
    public static string DefaultCategoryCodeForComponentType(string? type)
    {
        var t = (type ?? "").ToUpperInvariant();
        return t switch
        {
            "MONITOR" => "DISPLAYS",
            "SYSTEM_UNIT" or "CENTRAL_UNIT" => "PC-DESK",
            "STORAGE_DRIVE" => "STORAGE",
            "KEYBOARD" or "MOUSE" or "VIDEO_CABLE" or "POWER_CABLE" or "NETWORK_CABLE" => "PERIPHERALS",
            "POWER_ADAPTER" or "BATTERY" => "UPS",
            "NETWORK_MODULE" => "NETWORK",
            "RAM" => "COMPONENTS",
            _ => "PERIPHERALS",
        };
    }

    /// <summary>getDefaultCategoryForComponentType.</summary>
    public static CategoryRef? DefaultCategoryForComponentType(string? type, IReadOnlyList<CategoryRef> categories)
    {
        var target = DefaultCategoryCodeForComponentType(type);
        if (categories.Count == 0) return null;
        var exact = categories.FirstOrDefault(c => string.Equals(c.Code, target, StringComparison.OrdinalIgnoreCase));
        if (exact is not null) return exact;
        if (target == "DISPLAYS")
        {
            var display = categories.FirstOrDefault(c => DisplayWords().IsMatch(NonEmpty(c.Name) ?? c.NameFr ?? ""));
            if (display is not null) return display;
        }
        if (target is "STORAGE" or "PERIPHERALS" or "COMPONENTS")
        {
            var desk = categories.FirstOrDefault(c => string.Equals(c.Code, "PC-DESK", StringComparison.OrdinalIgnoreCase));
            if (desk is not null) return desk;
        }
        return categories[0];
    }

    /// <summary>getProfileLabel.</summary>
    public static string ProfileLabel(string? profile, string lang)
    {
        var match = Data.CompositionProfiles.FirstOrDefault(p => p.Value == profile);
        if (match is null) return lang == "fr" ? "Autre" : "آخر";
        return lang == "fr" ? match.LabelFr : match.LabelAr;
    }

    /// <summary>defaultCompositionProfile : lot bureautique, station, portable ou matériel autonome selon la catégorie.</summary>
    public static string DefaultCompositionProfile(CategoryRef? category)
    {
        var code = (category?.Code ?? "").ToUpperInvariant();
        var name = (category?.Name ?? "").ToLowerInvariant();
        if (code == "PC-DESK" || name.Contains("desktop") || name.Contains("مكتبي")) return "DESKTOP_SET";
        if (name.Contains("station") || name.Contains("workstation") || name.Contains("محطة")) return "WORKSTATION";
        if (code == "PC-PORT" || name.Contains("laptop") || name.Contains("محمول")) return "PORTABLE";
        return "SINGLE";
    }

    /// <summary>Gabarit de composant (template() de lib/equipment-components.js).</summary>
    public sealed record ComponentTemplate(string ComponentType, string Designation, string Brand, string Model, string? CategoryId);

    /// <summary>componentTemplatesForProfile.</summary>
    public static IReadOnlyList<ComponentTemplate> ComponentTemplatesForProfile(string? profile, string? brand, string? model, string lang, IReadOnlyList<CategoryRef> categories)
    {
        var fr = lang == "fr";
        ComponentTemplate T(string type, string frLabel, string arLabel, bool withIdentity = false) =>
            new(type, fr ? frLabel : arLabel, withIdentity ? brand ?? "" : "", withIdentity ? model ?? "" : "", DefaultCategoryForComponentType(type, categories)?.Id);
        return profile switch
        {
            "DESKTOP_SET" =>
            [
                T("SYSTEM_UNIT", "Unité Centrale", "الوحدة المركزية", true),
                T("MONITOR", "Écran", "الشاشة"),
                T("KEYBOARD", "Clavier", "لوحة المفاتيح"),
                T("MOUSE", "Souris", "الفأرة"),
                T("STORAGE_DRIVE", "Disque de Stockage", "قرص التخزين"),
                T("VIDEO_CABLE", "Câble Vidéo", "كابل الشاشة"),
                T("POWER_CABLE", "Câbles d’Alimentation", "كوابل التغذية"),
            ],
            "WORKSTATION" =>
            [
                T("SYSTEM_UNIT", "Unité Centrale (station)", "الوحدة المركزية (محطة)", true),
                T("MONITOR", "Écran 1", "الشاشة 1"),
                T("MONITOR", "Écran 2", "الشاشة 2"),
                T("KEYBOARD", "Clavier", "لوحة المفاتيح"),
                T("MOUSE", "Souris", "الفأرة"),
                T("VIDEO_CABLE", "Câbles Vidéo", "كوابل الشاشة"),
                T("POWER_CABLE", "Câbles d’Alimentation", "كوابل التغذية"),
            ],
            "ALL_IN_ONE" =>
            [
                T("STORAGE_DRIVE", "Disque de Stockage", "قرص التخزين"),
                T("KEYBOARD", "Clavier", "لوحة المفاتيح"),
                T("MOUSE", "Souris", "الفأرة"),
                T("POWER_ADAPTER", "Chargeur / Adaptateur", "الشاحن / محول الطاقة"),
            ],
            "PORTABLE" =>
            [
                T("STORAGE_DRIVE", "Disque de Stockage", "قرص التخزين"),
                T("POWER_ADAPTER", "Chargeur", "الشاحن"),
                T("BATTERY", "Batterie", "البطارية"),
            ],
            _ => [],
        };
    }

    private static string? NonEmpty(string? value) => string.IsNullOrEmpty(value) ? null : value;

    [GeneratedRegex(@"\(([^)]+)\)")]
    private static partial Regex Parenthesized();

    [GeneratedRegex("^[a-z]+$", RegexOptions.IgnoreCase)]
    private static partial Regex LettersOnly();

    [GeneratedRegex("([0-9]+[a-z]+|[a-z]+[0-9]+)", RegexOptions.IgnoreCase)]
    private static partial Regex LettersAndDigits();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();

    [GeneratedRegex(@"^(.*?)(\d+)$")]
    private static partial Regex TrailingDigits();

    [GeneratedRegex("clavier|souris|chargeur|adaptateur|batterie|keyboard|mouse|charger|battery|لوحة المفاتيح|فأرة|الفأرة|شاحن|بطارية|كابل|câble|cable")]
    private static partial Regex AccessoryWords();

    [GeneratedRegex("شاش|ecran|écran|monit|display", RegexOptions.IgnoreCase)]
    private static partial Regex DisplayWords();
}
