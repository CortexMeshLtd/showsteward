Feature: Trying my donation alerts

  @core @41/own-test-not-listed
  Scenario Outline: A test plays the alert I chose, and is never listed or counted
    Given Ko-fi is connected
    And I have the goal "Mic fund", with:
      | what   | is        |
      | Counts | Donations |
      | So far | £10.00    |
    When I send a test <alert> of £7.00 from ShowSteward
    Then somebody's <alert> alert plays with "<big line>"
    And 1 alert plays
    And the goal "Mic fund" is at 10
    And Ko-fi counts 0 events this month
    And Ko-fi has 0 recent events

    Examples:
      | alert      | big line |
      | donation   | £7.00    |
      | membership | Gold     |
      | shop order | £7.00    |
      | commission | £7.00    |

  @core @donations/test-says-why-not
  Scenario: When a test can't play, I am told why
    Given Ko-fi is connected
    And I am not live
    And the donation alert has:
      | what                | is |
      | Only while I'm live | on |
    When I send a test donation of £5.00 from ShowSteward
    Then I am told "No test was played. Only while you are live."
    And no alert plays
    When my stream starts
    And I hide my overlay
    And I send a test donation of £5.00 from ShowSteward
    Then I am told "No test was played. The overlay is hidden, so nothing on it can be seen or heard. Show it again in Overlay layouts, then try again."
    And no alert plays

  @screen @44/send-a-test
  Scenario: Testing a shop order for £7, and amounts that can't be tested
    Given Ko-fi is connected
    And I am on the Ko-fi page
    When I choose "Shop order" for "What to test"
    And I type "7" in "Send a test"
    And I press "Test"
    Then I am told "Test of £7.00 played"
    And "Recent events" says "Nothing yet."
    When I type "0" in "Send a test"
    And I press "Test"
    Then the page says "Type an amount above 0."
    When I type "five" in "Send a test"
    And I press "Test"
    Then the page says "Type an amount above 0."
    When I type "" in "Send a test"
    And I press "Test"
    Then the page says "Type an amount above 0."
    And no alert plays

  @screen @donations/smallest-amount-tidied
  Scenario: The smallest amount is written as money, or refused
    Given Ko-fi is connected
    And I am on the Ko-fi page
    When I type "£1.50" in "Smallest amount that plays an alert"
    And I press the key "Tab"
    Then "Smallest amount that plays an alert" has the words "£1.50"
    When I type "2" in "Smallest amount that plays an alert"
    And I press the key "Tab"
    Then "Smallest amount that plays an alert" has the words "£2.00"
    When I type "1,50" in "Smallest amount that plays an alert"
    And I press the key "Tab"
    Then "Smallest amount that plays an alert" has the words "£1.50"
    When I type "lots" in "Smallest amount that plays an alert"
    And I press the key "Tab"
    Then the page says "Type an amount, such as £1.00."
    And my Ko-fi settings are:
      | setting                             | is    |
      | Smallest amount that plays an alert | £1.50 |
