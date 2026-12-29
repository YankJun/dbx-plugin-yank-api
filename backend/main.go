package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"
)

type message struct {
	ID     json.RawMessage
	Method string
	Params json.RawMessage
}

type object = map[string]any

var (
	output  sync.Mutex
	running sync.Map
	storage sync.Mutex
)

func reply(id json.RawMessage, value any, err error) {
	if len(id) == 0 {
		return
	}
	r := object{"jsonrpc": "2.0", "id": id}
	if err != nil {
		r["error"] = object{"code": -32000, "message": err.Error()}
	} else {
		r["result"] = value
	}
	data, _ := json.Marshal(r)
	// JSON 转义最多将响应体扩为六倍，输出仍须小于 DBX 的 64 MiB 单行上限。
	if len(data) > 63<<20 {
		reply(id, nil, errors.New("结果超过 DBX 消息限制"))
		return
	}
	output.Lock()
	defer output.Unlock()
	os.Stdout.Write(append(data, '\n'))
}

func main() {
	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(nil, 8<<20)
	var wg sync.WaitGroup
	for scanner.Scan() {
		var m message
		if json.Unmarshal(scanner.Bytes(), &m) != nil {
			continue
		}
		if m.Method != "http/send" {
			v, e := handle(m)
			reply(m.ID, v, e)
			continue
		}
		var p request
		if json.Unmarshal(m.Params, &p) != nil || p.Token == "" {
			reply(m.ID, nil, errors.New("请求参数无效"))
			continue
		}
		ctx, cancel := context.WithCancel(context.Background())
		if _, exists := running.LoadOrStore(p.Token, cancel); exists {
			cancel()
			reply(m.ID, nil, errors.New("请求正在执行"))
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer cancel()
			defer running.Delete(p.Token)
			res, err := send(ctx, p)
			reply(m.ID, res, err)
		}()
	}
	wg.Wait()
}

func handle(m message) (any, error) {
	switch m.Method {
	case "plugin/initialize":
		var p struct {
			Host struct{ ProtocolVersions []int }
		}
		if json.Unmarshal(m.Params, &p) != nil || !slices.Contains(p.Host.ProtocolVersions, 1) {
			return nil, errors.New("需要 DBX Sidecar 协议 v1")
		}
		return object{"protocolVersion": 1, "capabilities": []string{}, "plugin": object{"id": "com.yank.api", "version": "0.1.5"}}, nil
	case "http/cancel":
		var p struct{ Token string }
		if json.Unmarshal(m.Params, &p) == nil {
			if cancel, ok := running.Load(p.Token); ok {
				cancel.(context.CancelFunc)()
			}
		}
		return true, nil
	case "workspace/load", "workspace/save":
		return workspace(m)
	}
	return nil, errors.New("未知方法")
}

func revision(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

func workspace(m message) (any, error) {
	storage.Lock()
	defer storage.Unlock()
	dir := os.Getenv("DBX_PLUGIN_DATA_DIR")
	// 旧版开发宿主仅提供 .dbx-dev/bin 下的可执行程序路径。
	if dir == "" {
		exe, err := os.Executable()
		base := filepath.Dir(filepath.Dir(exe))
		if err == nil && filepath.Base(base) == ".dbx-dev" {
			dir = filepath.Join(base, "plugin-data", "com.yank.api")
		}
	}
	if dir == "" {
		return nil, errors.New("DBX 未提供插件数据目录")
	}
	path := filepath.Join(dir, "workspace.json")
	old, err := os.ReadFile(path)
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	if len(old) > 0 && !json.Valid(old) {
		return nil, errors.New("工作区文件损坏，请先备份检查")
	}
	if m.Method == "workspace/load" {
		return object{"revision": revision(old), "data": json.RawMessage(old)}, nil
	}
	var p struct {
		Revision string
		Data     json.RawMessage
	}
	if json.Unmarshal(m.Params, &p) != nil || len(p.Data) == 0 || p.Data[0] != '{' {
		return nil, errors.New("无效工作区")
	}
	if p.Revision != revision(old) {
		return nil, errors.New("工作区已在其他窗口修改，请重新打开后再保存")
	}
	if len(p.Data) > 4<<20 {
		return nil, errors.New("工作区超过 4 MiB，请清理历史或过大的请求")
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	// 在同一目录写完后再替换，避免中途中断损坏原文件。
	f, err := os.CreateTemp(dir, ".workspace-*")
	if err != nil {
		return nil, err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(p.Data)
	closeErr := f.Close()
	if err != nil {
		return nil, err
	}
	if closeErr != nil {
		return nil, closeErr
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return nil, err
	}
	return revision(p.Data), nil
}
