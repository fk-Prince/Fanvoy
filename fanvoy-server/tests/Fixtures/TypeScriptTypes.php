<?php

declare(strict_types=1);

namespace Tests\Fixtures;

use RuntimeException;

/** Reads the types of docs/admin-api.ts and says where an answer differs from one. Knows only as much TypeScript as that file uses. */
final class TypeScriptTypes
{
    /** @var array<string, array{parameter: ?string, extends: ?string, body: string}> */
    private array $types = [];

    public function __construct(string $file)
    {
        $code = (string) preg_replace(['~/\*.*?\*/~s', '~(?<=[\s;{])//[^\n]*~'], '', (string) file_get_contents($file));
        preg_match_all('/export interface (\w+)(?:<(\w+)>)?(?: extends ([^{]+))? (\{.*?\n\})/s', $code, $interfaces, PREG_SET_ORDER);
        preg_match_all('/export type (\w+) =(.*?);\s*?\n/s', $code, $aliases, PREG_SET_ORDER);
        foreach ($interfaces as [, $name, $parameter, $extends, $body]) {
            $this->types[$name] = ['parameter' => $parameter ?: null, 'extends' => trim($extends) ?: null, 'body' => $body];
        }
        foreach ($aliases as [, $name, $body]) {
            $this->types[$name] = ['parameter' => null, 'extends' => null, 'body' => $body];
        }
    }

    /** @return list<string> */
    public function names(): array
    {
        return array_keys($this->types);
    }

    /** @return list<string> what is wrong, empty when it fits. A field that the type does not name is wrong too. */
    public function problems(mixed $value, string $type, string $at = 'answer'): array
    {
        $type = trim($type);
        $choices = self::split($type, '|');
        if (count($choices) > 1) {
            foreach ($choices as $choice) {
                if ($this->problems($value, $choice, $at) === []) {
                    return [];
                }
            }

            // The object among them says best what is missing.
            return is_array($value) ? $this->problems($value, $choices[0], $at) : ["{$at}: ".json_encode($value)." is not {$type}"];
        }
        if (str_ends_with($type, '[]')) {
            return ! is_array($value) || ! array_is_list($value) ? ["{$at} is not a list"]
                : array_merge(...array_map(fn (int $i): array => $this->problems($value[$i], self::inside(substr($type, 0, -2)), "{$at}[{$i}]"), array_keys($value)), ...[[]]);
        }
        if ($type[0] === '{') {
            return $this->object($value, self::fields($type), $at);
        }
        if (preg_match('/^(\w+)<(.*)>$/s', $type, $generic) === 1) {
            if ($generic[1] === 'Record') {
                [$key, $item] = self::split($generic[2], ',');

                return array_merge([], ...array_map(fn ($k): array => [...$this->problems($k, $key, "key of {$at}"), ...$this->problems($value[$k], $item, "{$at}.{$k}")], array_keys($value)));
            }

            return $this->object($value, $this->fieldsOf($type), $at);
        }
        $fits = match (true) {
            $type === 'Instant' => is_string($value) && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/', $value) === 1,
            $type === 'string' => is_string($value), $type === 'number' => is_int($value) || is_float($value),
            $type === 'boolean' => is_bool($value), $type === 'null' => $value === null,
            $type[0] === "'" => $value === trim($type, "'"),
            $type[0] === '`' => is_string($value) && $this->fitsTemplate($value, trim($type, '`')),
            default => null,
        };
        if ($fits !== null) {
            return $fits ? [] : ["{$at}: ".json_encode($value)." is not {$type}"];
        }
        $known = $this->types[$type] ?? throw new RuntimeException("Unknown type {$type}");

        return trim($known['body'])[0] === '{' ? $this->object($value, $this->fieldsOf($type), $at) : $this->problems($value, ltrim(trim($known['body']), '|'), $at);
    }

    private function fitsTemplate(string $value, string $template): bool
    {
        preg_match('/^(.*)\$\{(\w+)\}$/', $template, $part);

        return str_starts_with($value, $part[1]) && $this->problems(substr($value, strlen($part[1])), $part[2]) === [];
    }

    /** @param array<string, array{type: string, optional: bool}> $fields @return list<string> */
    private function object(mixed $value, array $fields, string $at): array
    {
        if (! is_array($value) || ($value !== [] && array_is_list($value))) {
            return ["{$at} is not an object"];
        }
        $problems = array_map(fn (string $extra): string => "{$at}.{$extra} is not in the type", array_keys(array_diff_key($value, $fields)));
        foreach ($fields as $name => $field) {
            if (array_key_exists($name, $value)) {
                array_push($problems, ...$this->problems($value[$name], $field['type'], "{$at}.{$name}"));
            } elseif (! $field['optional']) {
                $problems[] = "{$at}.{$name} is missing";
            }
        }

        return $problems;
    }

    /** @return array<string, array{type: string, optional: bool}> also those it extends */
    private function fieldsOf(string $type): array
    {
        preg_match('/^(\w+)(?:<(.*)>)?$/s', trim($type), $part);
        [$name, $argument] = [$part[1], $part[2] ?? null];
        if ($name === 'Omit') {
            [$from, $without] = self::split((string) $argument, ',');

            return array_diff_key($this->fieldsOf($from), [trim($without, " '") => true]);
        }
        $known = $this->types[$name] ?? throw new RuntimeException("Unknown type {$name}");
        $body = $known['parameter'] === null ? $known['body'] : (string) preg_replace("/\b{$known['parameter']}\b/", (string) $argument, $known['body']);

        return [...($known['extends'] === null ? [] : $this->fieldsOf($known['extends'])), ...self::fields($body)];
    }

    /** @return array<string, array{type: string, optional: bool}> */
    private static function fields(string $body): array
    {
        $fields = [];
        foreach (self::split(substr(trim($body), 1, -1), ';') as $line) {
            if (preg_match('/^(\w+)(\??):(.*)$/s', $line, $part) === 1) {
                $fields[$part[1]] = ['type' => trim($part[3]), 'optional' => $part[2] === '?'];
            }
        }

        return $fields;
    }

    private static function inside(string $type): string
    {
        return $type[0] === '(' ? substr($type, 1, -1) : $type;
    }

    /** @return list<string> the parts between separators that are not inside brackets */
    private static function split(string $text, string $separator): array
    {
        [$parts, $depth] = [[''], 0];
        foreach (str_split($text) as $letter) {
            $depth += match ($letter) {
                '{', '(', '<' => 1, '}', ')', '>' => -1, default => 0,
            };
            if ($letter === $separator && $depth === 0) {
                $parts[] = '';
            } else {
                $parts[count($parts) - 1] .= $letter;
            }
        }

        return array_values(array_filter(array_map(trim(...), $parts), fn (string $p): bool => $p !== ''));
    }
}
