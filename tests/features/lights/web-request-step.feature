Feature: A rule sends a web request

  @core @69/web-request-and-reply
  Scenario: Test sends the request now, just as it was typed, and shows the answer
    Given I have the rule "Board", with:
      | step        | does                                                                             |
      | When        | Somebody chats                                                                   |
      | Web request | POST to https://board.example, with the JSON {"who":"{user}","said":"{message}"} |
    And "https://board.example" answers "200 OK: 355 pounds" after 2 seconds
    When Kettle_Kat says 'that was "easy"' in chat
    Then "https://board.example" gets 1 request
    When I test the step "Web request" of "Board" with what they said
    Then "https://board.example" gets the request, with:
      | what | is              |
      | who  | Kettle_Kat      |
      | said | that was "easy" |
    When 2 seconds pass
    Then the step "Web request" says:
      | words      |
      | 200 OK     |
      | 2.0 s      |
      | 355 pounds |

  @core @69/live-event-sends-request @69/reply-in-chat-message @69/failed-request-and-file-address
  Scenario: The reply can be said in chat, and is left out when the request fails
    Given I am live
    And I have the rule "Board", with:
      | step                | does                                              |
      | When                | Somebody follows                                  |
      | Web request         | POST to https://board.example, waiting 10 seconds |
      | Send a chat message | The board says {reply}                            |
    And "https://board.example" answers "200 OK: 355 pounds"
    When Kettle_Kat follows me
    Then "https://board.example" gets 1 request
    And ShowSteward says "The board says 355 pounds" in chat
    When "https://board.example" answers "404 Not Found"
    And I test the rule "Board"
    Then "https://board.example" gets 1 request
    And the step "Web request" says "It answered 404 Not Found, so {reply} is left empty."
    And the step "Send a chat message" says "The board says"

  @core @lights/slow-site
  Scenario: A rule carries on when a site is down or slow
    Given I am live
    And I have the rule "Board", with:
      | step                | does                                              |
      | When                | Somebody follows                                  |
      | Web request         | POST to https://board.example, waiting 10 seconds |
      | Send a chat message | The board says {reply}                            |
    When "https://board.example" can't be reached
    And Rookwood follows me
    Then Activity says "ShowSteward couldn't reach board.example, so {reply} is left empty"
    And ShowSteward says "The board says" in chat
    When "https://board.example" answers "nothing"
    And SubSam follows me
    And 10 seconds pass
    Then Activity says "No answer within 10 seconds, so {reply} is left empty"
    And ShowSteward says "The board says" in chat

  @core @lights/address-refused
  Scenario Outline: The address <address> makes the step need a look, and nothing is sent
    Given I have the rule "Board", with:
      | step        | does                          |
      | Web request | POST to https://board.example |
    When I change the rule "Board" to have:
      | what    | is        |
      | Address | <address> |
    Then the rule "Board" needs a look
    And the step "Web request" says "<words>"
    When I test the rule "Board"
    Then the step "Web request" doesn't run

    Examples:
      | address                      | words                                                                                                         |
      | file:///C:/secrets.txt       | The address must start with https:// or http://.                                                              |
      | https://me:pass@example.com/ | Take the user name and password out of the address, and put them in a header kept secret.                     |
      | https://{user}.example.com/  | Put the event's details after the site's name: what a viewer types can't choose the site the request goes to. |

  @screen @69/in-add-a-step @68/disconnect-greys-steps
  Scenario Outline: A <thing> can use my lights, web requests and programs
    Given Philips Hue isn't connected
    And Home Assistant isn't connected
    And I have the <thing> "!board" open
    When I press "Add a step"
    Then "Lights and other apps" comes after "Counters"
    And the list "Lights and other apps" has:
      | step               |
      | Philips Hue lights |
      | Home Assistant     |
      | Web request        |
      | Run a program      |
      | Post to Discord    |
    And I can't press "Philips Hue lights", as "Connect your Hue Bridge first, in Integrations."
    And I can't press "Home Assistant", as "Connect Home Assistant first, in Integrations."
    When I choose "Web request"
    Then my settings are:
      | setting | is   |
      | Method  | POST |
    And the value of "Content-Type" is "application/json"
    When I choose "Run a program" for "Add a step"
    Then the page says:
      | words                                                                                                   |
      | No program chosen                                                                                       |
      | It runs the program itself, never through a command prompt, so the arguments can't start anything else. |

    Examples:
      | thing   |
      | rule    |
      | command |

  @screen @69/secret-looking-header
  Scenario: Header values become secret with their eye, or by themselves when they look like a key
    Given I have the rule "Board", with:
      | step        | does                                                            |
      | Web request | POST to https://board.example, with the header X-Board: abc4f2a |
    When I open the rule "Board"
    And I open "Step 1"
    And I press the eye of "X-Board"
    Then the value of "X-Board" is "Secret, ending …4f2a"
    And the eye of "X-Board" is a lock
    When I add the header "X-Api-Key"
    And I type "key4b1a" as the value of "X-Api-Key"
    Then the value of "X-Api-Key" shows dots
    And the page says "This looks like a key, so when you leave the box it is kept secret"
    And the rule "Board" is saved without "key4b1a"
    When I leave the box
    Then the value of "X-Api-Key" is "Secret, ending …4b1a"
    And the rule "Board" is saved without "key4b1a"

  @screen @lights/insert-reply
  Scenario: The editor helps me use the reply, and says what a test does for real
    Given I have the rule "Board", with:
      | step                | does                          |
      | Web request         | POST to https://board.example |
      | Send a chat message | The board says                |
    When I open the rule "Board"
    And I open "Step 2"
    Then "Insert" says "{reply} {user}"
    When I point at "Insert {reply}"
    Then the page says "What the web request before it answered"
    When I open "Test this rule"
    Then the page says "Lights, web requests and programs are used for real."
    When "https://board.example" answers "404 Not Found"
    And I open "Step 1"
    And I press "Test" on "Web request"
    Then "404 Not Found" is red
