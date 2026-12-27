<?php
declare(strict_types=1);

/** CSV, XLSX and PDF written by hand so no PHP extension or library is required. */
final class Export
{
    private const COLUMNS = [
        'measured_at' => 'Time (UTC)', 'temperature_c' => 'Temp C', 'pressure_hpa' => 'Pressure hPa',
        'baro_altitude_m' => 'Baro alt m', 'accel_x' => 'Ax', 'accel_y' => 'Ay', 'accel_z' => 'Az',
        'gyro_x' => 'Gx', 'gyro_y' => 'Gy', 'gyro_z' => 'Gz', 'roll_deg' => 'Roll', 'pitch_deg' => 'Pitch',
        'yaw_deg' => 'Yaw (rel)', 'latitude' => 'Latitude', 'longitude' => 'Longitude',
        'gps_altitude_m' => 'GPS alt m', 'speed_kmh' => 'Speed kmh', 'sats_used' => 'Sats',
        'hdop' => 'HDOP', 'rssi_dbm' => 'RSSI', 'snr_db' => 'SNR',
    ];
    private const MAX_ROWS = 20000;

    public static function run(array $user, Request $req, string $format): never
    {
        $id = (int) $req->query('device_id');
        $device = Data::device($user, $id);
        [$from, $to] = Data::window($req);
        $cols = implode(',', array_keys(self::COLUMNS));
        $args = [$id, gmdate('Y-m-d H:i:s', $from), gmdate('Y-m-d H:i:s', $to)];
        $count = (int) Db::val('SELECT COUNT(*) FROM telemetry_history WHERE device_id = ? AND measured_at BETWEEN ? AND ?', $args);
        $limit = $format === 'pdf' ? 2000 : ($format === 'xlsx' ? self::MAX_ROWS : PHP_INT_MAX);
        if ($count > $limit) {
            throw new ApiError(422, 'validation_failed', "This range has $count rows; the $format limit is $limit. Use CSV or a shorter range.");
        }
        $sql = "SELECT $cols FROM telemetry_history WHERE device_id = ? AND measured_at BETWEEN ? AND ? ORDER BY measured_at";
        $rows = $format === 'csv' ? [] : Db::all($sql, $args);
        Util::audit((int) $user['id'], 'export', "$format device=$id rows=$count");
        $name = preg_replace('/[^A-Za-z0-9_-]/', '_', $device['device_uid']) . '_' . gmdate('Ymd_His') . ($device['is_demo'] ? '_SIMULATED' : '');

        if ($format === 'csv') {
            // Streamed in pages so any range can be exported within shared-hosting memory limits.
            header('Content-Type: text/csv; charset=utf-8');
            header("Content-Disposition: attachment; filename=\"$name.csv\"");
            $f = fopen('php://output', 'w');
            fputcsv($f, array_values(self::COLUMNS), ',', '"', '');
            for ($offset = 0; $offset < $count; $offset += 2000) {
                foreach (Db::all("$sql LIMIT 2000 OFFSET $offset", $args) as $r) {
                    fputcsv($f, array_values($r), ',', '"', '');
                }
                flush();
            }
            exit;
        }
        if ($format === 'xlsx') {
            Response::file("$name.xlsx", 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', self::xlsx($rows));
        }
        $title = Util::setting('app_name', 'Telemetry Control Center') . ' - ' . $device['name'] . ($device['is_demo'] ? ' (SIMULATED DATA)' : '');
        Response::file("$name.pdf", 'application/pdf', self::pdf($title, $rows, $from, $to));
    }

    private static function xlsx(array $rows): string
    {
        $sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
        $cell = fn($v) => $v === null ? '<c/>'
            : (is_numeric($v) ? "<c><v>$v</v></c>" : '<c t="inlineStr"><is><t>' . htmlspecialchars((string) $v, ENT_XML1) . '</t></is></c>');
        foreach ([array_values(self::COLUMNS), ...array_map('array_values', $rows)] as $r) {
            $sheet .= '<row>' . implode('', array_map($cell, $r)) . '</row>';
        }
        $sheet .= '</sheetData></worksheet>';
        $head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
        $rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
        return self::zip([
            '[Content_Types].xml' => $head . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
            '_rels/.rels' => $head . "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"$rel/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>",
            'xl/workbook.xml' => $head . "<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"$rel\"><sheets><sheet name=\"Telemetry\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
            'xl/_rels/workbook.xml.rels' => $head . "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"$rel/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>",
            'xl/worksheets/sheet1.xml' => $sheet,
        ]);
    }

    /** ZIP with stored (uncompressed) entries. */
    private static function zip(array $files): string
    {
        $data = '';
        $dir = '';
        foreach ($files as $name => $body) {
            $meta = pack('vvvvvVVVv', 20, 0, 0, 0, 0x21, crc32($body), strlen($body), strlen($body), strlen($name)) . pack('v', 0);
            $offset = strlen($data);
            $data .= "PK\x03\x04" . $meta . $name . $body;
            $dir .= "PK\x01\x02" . pack('v', 20) . $meta . pack('vvvVV', 0, 0, 0, 0, $offset) . $name;
        }
        return $data . $dir . "PK\x05\x06" . pack('vvvvVVv', 0, 0, count($files), count($files), strlen($dir), strlen($data), 0);
    }

    private static function pdf(string $title, array $rows, int $from, int $to): string
    {
        $pick = ['measured_at' => 20, 'temperature_c' => 9, 'pressure_hpa' => 10, 'baro_altitude_m' => 10,
            'latitude' => 12, 'longitude' => 12, 'speed_kmh' => 9, 'rssi_dbm' => 6, 'snr_db' => 6];
        $line = function (array $values) use ($pick): string {
            $s = '';
            foreach (array_values($pick) as $i => $w) {
                $s .= str_pad((string) ($values[$i] ?? '-'), $w + 1);
            }
            return $s;
        };
        $lines = [
            'Range (UTC): ' . gmdate('Y-m-d H:i', $from) . ' to ' . gmdate('Y-m-d H:i', $to),
            'Samples: ' . count($rows),
            '',
        ];
        foreach (['temperature_c', 'pressure_hpa', 'baro_altitude_m', 'speed_kmh', 'rssi_dbm'] as $f) {
            $v = array_filter(array_column($rows, $f), fn($x) => $x !== null);
            $lines[] = str_pad(self::COLUMNS[$f], 16) . ($v
                ? sprintf('min %.2f   max %.2f   avg %.2f', min($v), max($v), array_sum($v) / count($v))
                : 'no data');
        }
        $lines[] = '';
        $header = $line(array_map(fn($k) => self::COLUMNS[$k], array_keys($pick)));
        $pages = [];
        $page = [...$lines, $header];
        foreach ($rows as $r) {
            if (count($page) >= 55) {
                $pages[] = $page;
                $page = [$header];
            }
            $page[] = $line(array_map(fn($k) => $r[$k], array_keys($pick)));
        }
        $pages[] = $page;

        $esc = fn(string $s) => str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], preg_replace('/[^\x20-\x7e]/', '?', $s));
        $objects = [1 => '<< /Type /Catalog /Pages 2 0 R >>', 3 => '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'];
        $kids = [];
        $n = 4;
        foreach ($pages as $i => $pageLines) {
            $c = "BT /F1 12 Tf 30 565 Td (" . $esc($title) . ") Tj /F1 8 Tf 0 -20 Td 9 TL\n";
            foreach ($pageLines as $l) {
                $c .= '(' . $esc($l) . ") Tj T*\n";
            }
            $c .= 'ET BT /F1 8 Tf 760 20 Td (Page ' . ($i + 1) . '/' . count($pages) . ') Tj ET';
            $objects[$n] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents " . ($n + 1) . ' 0 R >>';
            $objects[$n + 1] = '<< /Length ' . strlen($c) . " >>\nstream\n$c\nendstream";
            $kids[] = "$n 0 R";
            $n += 2;
        }
        $objects[2] = '<< /Type /Pages /Kids [' . implode(' ', $kids) . '] /Count ' . count($kids) . ' >>';
        ksort($objects);
        $pdf = "%PDF-1.4\n";
        $offsets = [];
        foreach ($objects as $num => $body) {
            $offsets[] = strlen($pdf);
            $pdf .= "$num 0 obj\n$body\nendobj\n";
        }
        $xref = strlen($pdf);
        $pdf .= "xref\n0 " . (count($objects) + 1) . "\n0000000000 65535 f \n";
        foreach ($offsets as $o) {
            $pdf .= sprintf("%010d 00000 n \n", $o);
        }
        return $pdf . "trailer\n<< /Size " . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n$xref\n%%EOF";
    }
}
