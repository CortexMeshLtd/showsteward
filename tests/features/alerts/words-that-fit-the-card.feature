Feature: Words that fit the card

  @screen @5/long-main-line-warned
  Scenario: A first line that is far too long, a short one, and one I paste
    Given I have the cheer alert open
    When I type "{user} just cheered {amount} bits! Thank you so much, that is absolutely incredible, the whole of chat is losing it right now and so am I" in "First line"
    Then nothing is cut off
    And "137 characters. About" is amber
    And the page says "The first line is too long to read on stream"
    And the page says "The card makes it smaller and cuts it after"
    When I type "{user} cheered!" in "First line"
    Then the page doesn't say "The first line is too long to read on stream"
    And "15 characters. About" is grey
    When I paste these lines in "First line":
      | line      |
      | Thank you |
      | legend    |
    Then "First line" has the words "Thank you legend"

  @screen @alerts/number-that-cannot-be-right
  Scenario Outline: A time or an amount that can't be right
    Given the cheer alert has:
      | what              | is         |
      | How long it stays | 10 seconds |
    And I have the <alert> alert open
    When I set "<box>" to "<text>"
    Then the page says "<words>"
    And the <alert> alert is as I left it

    Examples:
      | alert    | box              | text | words                                                                                                         |
      | cheer    | Seconds it stays | ages | Enter a number of seconds using digits only.                                                                  |
      | cheer    | Seconds it stays | 0.5  | A set time must be from 1 to 60 seconds.                                                                      |
      | cheer    | Seconds it stays | 61   | A set time must be from 1 to 60 seconds.                                                                      |
      | raid     | Only from        | 1.5  | Only from: enter the viewers as a whole number, 1 or more, using digits only, or leave it empty for any.      |
      | donation | Only from        | 0    | Only from: enter the British pounds as an amount, 0.01 or more, using digits only, or leave it empty for any. |
