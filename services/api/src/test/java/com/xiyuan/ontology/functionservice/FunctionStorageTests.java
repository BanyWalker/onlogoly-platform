package com.xiyuan.ontology.functionservice;

import static com.xiyuan.ontology.functionservice.FunctionJson.*;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FunctionStorageTests {
	@TempDir Path directory;
	@Test void transactionsRecoverAndFailedCommandsDoNotCommit()throws Exception{
		try(var store=new FunctionStore(directory.toString())){store.transact("actor","create",tx->{tx.put("functions","fn",object().put("id","fn").put("revision",1));return null;});assertThrows(IllegalArgumentException.class,()->store.transact("actor","fail",tx->{tx.put("functions","fn",object().put("id","fn").put("revision",999));throw new IllegalArgumentException();}));}
		try(var reopened=new FunctionStore(directory.toString())){assertNull(reopened.problem());assertEquals(1,reopened.get("functions","fn").path("revision").asInt());}
	}
	@Test void concurrentMutationsAreSerialAndSecondWriterFailsClosed()throws Exception{
		try(var store=new FunctionStore(directory.toString());var other=new FunctionStore(directory.toString())){assertNotNull(other.problem());assertThrows(FunctionFailure.class,()->other.list("functions"));try(var executor=Executors.newVirtualThreadPerTaskExecutor()){var futures=new java.util.ArrayList<Future<?>>();for(int i=0;i<30;i++){int n=i;futures.add(executor.submit(()->store.transact("actor","create",tx->{tx.put("functions","fn"+n,object().put("id","fn"+n));return null;})));}for(var future:futures)future.get();}assertEquals(30,store.list("functions").size());}
		try(var recovered=new FunctionStore(directory.toString())){assertNull(recovered.problem());assertEquals(30,recovered.list("functions").size());}
	}
	@Test void incompleteTailIsPreservedAndInteriorCorruptionIsNotReset()throws Exception{
		Path journal=directory.resolve("function-service/journal.jsonl");try(var store=new FunctionStore(directory.toString())){store.transact("actor","create",tx->{tx.put("functions","fn",object().put("id","fn"));return null;});}
		Files.writeString(journal,"{\"partial\":",StandardOpenOption.APPEND);try(var recovered=new FunctionStore(directory.toString())){assertNull(recovered.problem());assertNotNull(recovered.get("functions","fn"));}
		try(var files=Files.list(journal.getParent())){assertTrue(files.anyMatch(p->p.getFileName().toString().startsWith("incomplete-")));}
		String original=Files.readString(journal);Files.writeString(journal,original.replace("\"actor\":\"actor\"","\"actor\":\"tampered\""));
		try(var broken=new FunctionStore(directory.toString())){assertNotNull(broken.problem());assertEquals(original.replace("\"actor\":\"actor\"","\"actor\":\"tampered\""),Files.readString(journal));}
	}
	@Test void schemasRejectUnsupportedKeywordsAndValidatePointers(){
		var schema=parse("{\"type\":\"object\",\"properties\":{\"items\":{\"type\":\"array\",\"items\":{\"type\":\"integer\"}}},\"required\":[\"items\"]}");assertTrue(FunctionSchema.check(schema).isEmpty());assertEquals("/items/1",FunctionSchema.validate(schema,parse("{\"items\":[1,1.5]}")).get(0).path("location").asText());assertFalse(FunctionSchema.validate(schema,parse("{\"items\":[],\"other\":1}")).isEmpty());assertFalse(FunctionSchema.check(parse("{\"type\":\"object\",\"format\":\"date\"}")).isEmpty());assertThrows(FunctionFailure.class,()->parse("{\"x\":1,\"x\":2}"));
	}
}
