Feature: A web request can't be turned against me

  @core @lights/replay-sends-nothing
  Scenario: A replay only says what would be sent and run
    Given I am live
    And the follow alert also does:
      | step          | does                          |
      | Web request   | POST to https://board.example |
      | Run a program | lights.exe                    |
    When Kettle_Kat follows me
    And Kettle_Kat's follow alert finishes
    Then "https://board.example" gets 1 request
    And the program "lights.exe" is started with ""
    When I replay Kettle_Kat's follow alert
    And Kettle_Kat's follow alert finishes
    Then "https://board.example" gets no request
    And the program "lights.exe" isn't started
    And the step "Web request" says "Replay: would send POST to the address, and nothing was sent"
    And the step "Run a program" says "Replay: would run lights.exe, and nothing was run"

  @core @lights/rehearsal-sends-nothing @lights/program-only-pretend
  Scenario: A rehearsal only says what would be sent and run
    Given the follow alert also does:
      | step          | does                          |
      | Web request   | POST to https://board.example |
      | Run a program | lights.exe                    |
    When I start a rehearsal
    And a pretend viewer follows me
    And 20 seconds pass
    Then "https://board.example" gets no request
    And the program "lights.exe" isn't started
    And the step "Web request" says "Rehearsal: would send POST to the address, and nothing was sent"
    And the step "Run a program" says "Rehearsal: would run lights.exe, and nothing was run"

  @core @69/redirect-to-your-home
  Scenario: A site can't send my request on to my home, unless I typed that address myself
    Given I have the rule "Board", with:
      | step        | does                          |
      | Web request | POST to https://board.example |
    And "https://board.example" sends requests on to "http://192.168.1.1"
    When the rule "Board" runs
    Then "http://192.168.1.1" gets no request
    And the step "Web request" says "The site sent it on to this PC or your home network, so ShowSteward stopped. If that is where it should go, type that address in the step."
    When I change the rule "Board" to have:
      | what    | is                 |
      | Address | http://192.168.1.1 |
    And the rule "Board" runs
    Then "http://192.168.1.1" gets 1 request

  @core @lights/header-kept-secret
  Scenario: A secret header is kept safe, and only ever sent to the site I typed it for
    Given I have the rule "Board", with:
      | step        | does                              |
      | Web request | No address, with X-Board: abc4f2a |
    When I make the header "X-Board" secret
    Then I am told "Type the address first: a secret value is kept for that site, and sent nowhere else."
    And "abc4f2a" isn't in my computer's secure store
    When I change the rule "Board" to have:
      | what    | is                    |
      | Address | https://board.example |
    And I make the header "X-Board" secret
    Then "abc4f2a" is in my computer's secure store
    And "abc4f2a" is in none of ShowSteward's files
    When I change the rule "Board" to have:
      | what    | is                    |
      | Address | https://other.example |
    And the rule "Board" runs
    Then "https://other.example" gets no request
    And the step "Web request" says 'The secret value of the header "X-Board" was kept for board.example'

  @core @lights/secret-not-sent-on
  Scenario: A secret isn't passed to a site I didn't choose
    Given I have the rule "Board", with:
      | step        | does                                                        |
      | Web request | GET https://board.example, with the secret X-Board: abc4f2a |
    And "https://board.example" sends requests on to "https://other.example"
    When the rule "Board" runs
    Then "https://board.example" gets the request, with:
      | what    | is      |
      | X-Board | abc4f2a |
    And "https://other.example" gets the request, with:
      | what    | is      |
      | X-Board | Nothing |

  @by-hand @lights/real-web-service @to-build
  Scenario: A request reaches a real web service while I am live
    Given I am live, and a rule sends a web request to a service outside my home when someone follows
    When a real viewer follows me
    Then the service shows the request arrived
