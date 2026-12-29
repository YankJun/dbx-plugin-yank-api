package main

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

type request struct {
	Token, Method, URL, Body string
	Headers                  [][2]string
	Timeout                  int
	Follow                   bool
}

const bodyLimit = 10 << 20

func send(ctx context.Context, p request) (any, error) {
	if p.Timeout < 1 || p.Timeout > 300 {
		return nil, errors.New("超时范围为 1 到 300 秒")
	}
	req, err := http.NewRequestWithContext(ctx, p.Method, p.URL, strings.NewReader(p.Body))
	if err != nil || req.URL.Hostname() == "" || (req.URL.Scheme != "http" && req.URL.Scheme != "https") {
		return nil, errors.New("请检查 HTTP(S) 地址或请求方法")
	}
	for _, kv := range p.Headers {
		if strings.EqualFold(kv[0], "Host") {
			req.Host = kv[1]
		} else {
			req.Header.Add(kv[0], kv[1])
		}
	}
	client := http.Client{Timeout: time.Duration(p.Timeout) * time.Second}
	client.CheckRedirect = func(next *http.Request, via []*http.Request) error {
		if !p.Follow {
			return http.ErrUseLastResponse
		}
		if len(via) >= 10 {
			return errors.New("重定向次数过多")
		}
		// 跨站重定向时保留响应，防止自定义凭证头被带到其他站点。
		if next.URL.Scheme != req.URL.Scheme || !strings.EqualFold(next.URL.Host, req.URL.Host) {
			return http.ErrUseLastResponse
		}
		return nil
	}
	start := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, bodyLimit+1))
	if err != nil {
		return nil, err
	}
	elapsed := time.Since(start).Milliseconds()
	truncated := len(b) > bodyLimit
	if truncated {
		b = b[:bodyLimit]
	}
	binary := !utf8.Valid(b)
	body := string(b)
	if binary {
		body = base64.StdEncoding.EncodeToString(b)
	}
	return object{"status": resp.StatusCode, "label": resp.Status, "headers": resp.Header, "body": body,
		"url": resp.Request.URL.String(), "size": len(b), "ms": elapsed, "binary": binary, "truncated": truncated}, nil
}
