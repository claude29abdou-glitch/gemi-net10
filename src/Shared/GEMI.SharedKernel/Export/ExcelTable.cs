using ClosedXML.Excel;

namespace GEMI.SharedKernel.Export;

/// <summary>
/// En-tête officiel d'un état Excel (option officialReportTitle de downloadExcel) : lignes de l'en-tête
/// administratif, titre, logos ESG/ANP, signature et mise en page A4.
/// </summary>
public sealed record ExcelReportHeader(
    string Title,
    IReadOnlyList<string> HeaderLines,
    string Signature,
    string Orientation = "landscape",
    byte[]? LogoLeft = null,
    byte[]? LogoRight = null);

/// <summary>
/// Feuille Excel simple (portage de downloadExcel de lib/excel-client.js) : en-tête gras blanc sur fond
/// teal figé, filtre automatique, largeurs ajustées au contenu (10 à 60 caractères).
/// </summary>
public static class ExcelTable
{
    public const string XlsxMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    public static byte[] Build(string sheetName, IReadOnlyList<string> headers, IEnumerable<IReadOnlyList<object?>> rows,
        ExcelReportHeader? official = null)
    {
        var safeName = new string((sheetName ?? "Export").Select(ch => @":\/?*[]".Contains(ch) ? '-' : ch).ToArray());
        if (safeName.Length > 31) safeName = safeName[..31];
        if (safeName.Length == 0) safeName = "Export";

        using var workbook = new XLWorkbook();
        var sheet = workbook.Worksheets.Add(safeName);
        var headerRow = official is null ? 1 : 9;
        var pageColumns = official is null ? headers.Count : Math.Max(7, headers.Count);

        if (official is not null)
        {
            for (var i = 0; i < official.HeaderLines.Count; i++)
            {
                var rowNumber = i + 1;
                var range = sheet.Range(rowNumber, 2, rowNumber, Math.Max(2, pageColumns - 1)).Merge();
                range.FirstCell().Value = official.HeaderLines[i];
                range.Style.Font.FontName = "Times New Roman";
                range.Style.Font.FontSize = 10;
                range.Style.Font.Bold = true;
                range.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
                range.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
                range.Style.Alignment.ShrinkToFit = true;
                sheet.Row(rowNumber).Height = 19;
            }
            sheet.Row(6).Height = 9;
            var title = sheet.Range(7, 1, 7, pageColumns).Merge();
            title.FirstCell().Value = official.Title;
            title.Style.Font.FontSize = 14;
            title.Style.Font.Bold = true;
            title.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            title.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
            sheet.Row(7).Height = 25;
            sheet.Row(8).Height = 9;
            AddLogo(sheet, official.LogoLeft, 1);
            AddLogo(sheet, official.LogoRight, pageColumns);
        }

        var longest = headers.Select(h => h.Length).ToArray();
        for (var c = 0; c < headers.Count; c++) sheet.Cell(headerRow, c + 1).Value = headers[c];

        var r = headerRow + 1;
        foreach (var row in rows)
        {
            for (var c = 0; c < headers.Count; c++)
            {
                var value = c < row.Count ? row[c] : null;
                var cell = sheet.Cell(r, c + 1);
                switch (value)
                {
                    case null: cell.Value = ""; break;
                    case int i: cell.Value = i; break;
                    case long l: cell.Value = l; break;
                    case double d: cell.Value = d; break;
                    case decimal m: cell.Value = m; break;
                    default: cell.Value = value.ToString(); break;
                }
                longest[c] = Math.Max(longest[c], value?.ToString()?.Length ?? 0);
            }
            r++;
        }

        var header = sheet.Row(headerRow);
        header.Style.Font.Bold = true;
        header.Style.Font.FontColor = XLColor.White;
        header.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
        header.Style.Alignment.WrapText = true;
        if (headers.Count > 0)
        {
            sheet.Range(headerRow, 1, headerRow, headers.Count).Style.Fill.BackgroundColor = XLColor.FromArgb(0x0F, 0x76, 0x6E);
            sheet.Range(headerRow, 1, Math.Max(headerRow, r - 1), headers.Count).SetAutoFilter();
        }
        sheet.SheetView.FreezeRows(headerRow);
        for (var c = 0; c < headers.Count; c++) sheet.Column(c + 1).Width = Math.Min(60, Math.Max(10, longest[c] + 2));

        if (official is not null)
        {
            for (var c = headers.Count + 1; c <= pageColumns; c++) sheet.Column(c).Width = 12;
            var signatureRow = r + 1;
            var signature = sheet.Range(signatureRow, Math.Max(1, pageColumns - 2), signatureRow, pageColumns).Merge();
            signature.FirstCell().Value = official.Signature;
            signature.Style.Font.Bold = true;
            signature.Style.Font.FontSize = 11;
            signature.Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;
            signature.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
            sheet.Row(signatureRow).Height = 38;
            sheet.PageSetup.PaperSize = XLPaperSize.A4Paper;
            sheet.PageSetup.PageOrientation = official.Orientation == "portrait" ? XLPageOrientation.Portrait : XLPageOrientation.Landscape;
            sheet.PageSetup.FitToPages(1, 0);
            sheet.PageSetup.PrintAreas.Add(1, 1, signatureRow, pageColumns);
        }

        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }

    private static void AddLogo(IXLWorksheet sheet, byte[]? image, int column)
    {
        if (image is not { Length: > 0 }) return;
        using var stream = new MemoryStream(image);
        sheet.AddPicture(stream).MoveTo(sheet.Cell(1, Math.Max(1, column))).WithSize(62, 72);
    }
}
