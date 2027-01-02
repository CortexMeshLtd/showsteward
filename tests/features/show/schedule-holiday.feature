Feature: Telling viewers I am on holiday

  @core @show/holiday-set-on-twitch
  Scenario Outline: A holiday goes on Twitch with my two days, and I'm back ends it
    Given it is "Friday 18 December 12:00"
    And <my schedule>
    When I set my holiday from "18 December" to "24 December"
    Then Twitch shows I am away from "now" to "the end of 24 December"
    And <what is next>
    When I press "I'm back"
    Then Twitch doesn't show I am away

    Examples:
      | my schedule                                       | what is next                                       |
      | "Weekly build" is on my schedule on "Friday 19:00" | my next stream is on "Friday 25 December at 19:00" |
      | nothing is on my schedule                         | there is no next stream                            |

  @core @show/holiday-ends-by-itself
  Scenario: A holiday switches itself off the day after, but not one I made longer on Twitch
    Given it is "Thursday 24 December 23:00"
    And "Weekly build" is on my schedule on "Friday 19:00"
    When I set my holiday from "24 December" to "24 December"
    And 2 hours pass
    Then Twitch doesn't show I am away
    When I set my holiday from "26 December" to "26 December"
    And I make my holiday a day longer on Twitch's own site
    And 2 days pass
    Then Twitch shows I am away from "the start of 26 December" to "the end of 27 December"

  @core @show/holiday-days-refused
  Scenario Outline: Days that can't be a holiday are refused
    Given it is "17 December"
    When I set my holiday from "<first>" to "<last>"
    Then I am told "<why>"
    And nothing is sent to Twitch

    Examples:
      | first       | last        | why                                                   |
      | 20 December | 19 December | The last day is before the first. Change one of them. |
      | 10 December | 16 December | Those days have gone by. Choose later ones.           |

  @screen @54/take-a-holiday
  Scenario: The card says until when, and asks about the next one once it is over
    Given it is "Friday 18 December 12:00"
    And "Weekly build" is on my schedule on "Friday 19:00"
    And Twitch shows I am away from "18 December" to "24 December"
    When I open the Schedule page
    Then the page says "You are on holiday until Thursday 24 December"
    And the page says "It switches itself off on Friday, while ShowSteward is open."
    When I press "I'm back"
    Then the page says "Going away?"
    And "Holiday" is off
    And the page has no "I'm back"
    When I set "First day away" to "28 December"
    And I set "Last day away" to "31 December"
    And I turn on "Holiday"
    Then ShowSteward is asked to "Set my holiday", with:
      | what           | is          |
      | First day away | 28 December |
      | Last day away  | 31 December |
    And I am told "Your holiday is on Twitch"
