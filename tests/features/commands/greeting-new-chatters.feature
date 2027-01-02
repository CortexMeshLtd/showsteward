Feature: Greeting new chatters

  @core @8a/first-time-in-chat
  Scenario: Only somebody new is welcomed, once ever, unless I forget who has chatted
    Given I am live
    And I have the rule "Welcome", with:
      | what    | is                                      |
      | Trigger | Someone chats                           |
      | Check   | First time in your chat                 |
      | Step    | Send a chat message: "Welcome, {user}!" |
    When these people chat:
      | who            | says |
      | my own account | hi   |
      | my bot account | hi   |
      | Nightbot       | hi   |
      | NewHere        | hi   |
      | NewHere        | hi   |
    Then ShowSteward answers only NewHere
    And ShowSteward says "Welcome, NewHere!" in chat
    When my stream ends
    And 1 day passes
    And my stream starts
    And these people chat:
      | who      | says |
      | NewHere  | hi   |
      | Rookwood | hi   |
    Then ShowSteward answers only Rookwood
    When ShowSteward restarts
    And NewHere says "hi" in chat
    Then nothing is said in chat
    When I forget who has chatted
    And NewHere says "hi" in chat
    Then ShowSteward says "Welcome, NewHere!" in chat

  @screen @commands/what-first-time-means
  Scenario: The check says what first time means, and forgets everybody when I ask it to
    Given ShowSteward has seen 3 viewers in my chat
    And I have the rule "Welcome", with:
      | what    | is                                      |
      | Trigger | Someone chats                           |
      | Step    | Send a chat message: "Welcome, {user}!" |
    And I have the rule "Welcome" open
    When I add the check "First time in your chat"
    And I open "It is their first time in your chat"
    Then the page says "It is their first time in your chat"
    And the page says "The first time ShowSteward has seen them in your chat (it starts counting when you first connect)."
    And the page says "ShowSteward has seen 3 viewers in your chat. It keeps their Twitch IDs and nothing else, stored locally on this computer, and we have no access to them."
    When I press "Save"
    And I press "Test this rule"
    Then the test says "Check passed"
    When I press "Forget who has chatted"
    Then I am asked "Forget who has chatted?"
    When I answer "Forget"
    Then I am told "Forgot who has chatted"
    And I am told "Everyone counts as new in your chat again."
    And the page says "ShowSteward has seen 0 viewers in your chat."

  @core @8a/greeting-once-over-restart
  Scenario: Nobody is greeted twice in one stream
    Given I am live
    And I have the rule "Hello again", with:
      | what    | is                                           |
      | Trigger | Someone chats                                |
      | Check   | It is the viewer's first message this stream |
      | Step    | Send a chat message: "Hello, {user}!"        |
    When Kettle_Kat says "hi" in chat
    Then ShowSteward says "Hello, Kettle_Kat!" in chat
    When ShowSteward restarts
    And these people chat:
      | who        | says |
      | Kettle_Kat | hi   |
      | Rookwood   | hi   |
    Then ShowSteward answers only Rookwood
    When my stream drops
    And my stream comes back within 10 minutes
    And Kettle_Kat says "hi" in chat
    Then nothing is said in chat
    When my stream ends
    And 1 day passes
    And my stream starts
    And Kettle_Kat says "hi" in chat
    Then ShowSteward says "Hello, Kettle_Kat!" in chat
